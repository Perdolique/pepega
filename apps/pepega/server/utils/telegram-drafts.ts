import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, inArray, isNotNull, lte, ne, or, sql } from 'drizzle-orm'
import { createError, useRuntimeConfig } from 'nuxt/server'
import { decrypt, encrypt } from '@pepega/utils/crypto'
import { tables, type createDatabase } from './database'
import * as v from 'valibot'
import logger from './logger'
import { getValidatedEncryptionKey } from './validation'
import type { TelegramAttemptStatus } from '@pepega/database/types'

type Database = ReturnType<typeof createDatabase>

const drafts = tables.telegramConnectionDrafts
const { notifications, streamers } = tables
const liveStatuses: TelegramAttemptStatus[] = ['waiting', 'choosing', 'awaiting_confirmation']
const databaseNow = sql`statement_timestamp()`

const twitchChannel = {
  broadcasterId: streamers.broadcasterId,
  login: streamers.login,
  displayName: streamers.displayName
}

function ownedNotifications(db: Database, userId: string) {
  return db.select({ id: notifications.id })
    .from(notifications)
    .innerJoin(streamers, eq(streamers.id, notifications.streamerId))
    .where(
      and(eq(streamers.userId, userId), eq(notifications.eventType, 'stream.online'))
    )
}

function ownedDraft(db: Database, userId: string, draftId: string) {
  return and(
    eq(drafts.id, draftId),
    eq(drafts.userId, userId),
    inArray(drafts.notificationId, ownedNotifications(db, userId))
  )
}

async function newAttempt() {
  const { telegramBotName: botName } = useRuntimeConfig().public

  if (typeof botName !== 'string' || !/^@[a-z\d_]+$/iu.test(botName)) {
    throw new Error('Invalid Telegram bot name')
  }

  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const encryptionKey = getValidatedEncryptionKey()
  const encryptedToken = await encrypt(token, encryptionKey)
  const attemptId = randomUUID()
  const expiresAt = sql`clock_timestamp() + interval '5 minutes'`

  return {
    attemptId,
    botName,
    tokenHash,
    encryptedToken,
    expiresAt
  }
}

export async function readTelegramDraft(db: Database, userId: string, draftId: string) {
  // Expiry also applies before a verified candidate has been confirmed on the website.
  const effectiveStatus = sql<TelegramAttemptStatus>`case
    when ${inArray(drafts.status, liveStatuses)}
      and ${drafts.expiresAt} <= ${databaseNow} then 'expired'
    else ${drafts.status} end`

  const [row] = await db.select({
    draftId: drafts.id,
    notificationId: drafts.notificationId,
    message: drafts.message,
    attemptId: drafts.attemptId,
    expiresAt: drafts.expiresAt,
    botName: drafts.botName,
    encryptedToken: drafts.encryptedToken,
    status: effectiveStatus,
    candidate: drafts.candidate,
    twitchChannel
  })
    .from(drafts)
    .innerJoin(notifications, eq(drafts.notificationId, notifications.id))
    .innerJoin(streamers, eq(notifications.streamerId, streamers.id))
    .where(
      and(eq(drafts.id, draftId), eq(drafts.userId, userId), eq(streamers.userId, userId))
    )

  if (!row) {
    throw createError({
      status: 404,
      statusText: 'Draft not found'
    })
  }

  let status = row.status
  let startUrl: string | null = null

  if (status === 'waiting' || status === 'choosing') {
    try {
      const encryptionKey = getValidatedEncryptionKey()
      const token = await decrypt(row.encryptedToken, encryptionKey)
      const botUsername = row.botName.slice(1)

      startUrl = `https://t.me/${botUsername}?start=${token}`
    } catch (error) {
      // A key change can invalidate the saved link without affecting the draft.
      logger.error('Failed to restore a Telegram start link', error)

      status = 'failed'
    }
  }

  const expiresAt = row.expiresAt.toISOString()
  const savedMessage: unknown = JSON.parse(row.message)
  const message = v.parse(v.string(), savedMessage)

  return {
    draftId: row.draftId,
    notificationId: row.notificationId,
    message,
    twitchChannel: row.twitchChannel,
    attemptId: row.attemptId,
    expiresAt,
    status,
    candidate: row.candidate,
    startUrl
  }
}

interface StartDraft {
  userId: string;
  draftId: string;
  notificationId: number;
  message: string;
}

export async function startTelegramDraft(db: Database, input: StartDraft) {
  const { userId, draftId, notificationId, message } = input
  const owned = ownedNotifications(db, userId).as('owned')
  const attempt = await newAttempt()
  const encodedMessage = JSON.stringify(message)

  // Check notification ownership in the same statement that creates the draft.
  const source = db.select({
    id: sql`${draftId}::uuid`.as('id'),
    userId: sql`${userId}::uuid`.as('userId'),
    notificationId: owned.id,
    message: sql`${encodedMessage}`.as('message'),
    attemptId: sql`${attempt.attemptId}::uuid`.as('attemptId'),
    botName: sql`${attempt.botName}`.as('botName'),
    tokenHash: sql`${attempt.tokenHash}`.as('tokenHash'),
    encryptedToken: sql`${attempt.encryptedToken}`.as('encryptedToken'),
    expiresAt: attempt.expiresAt.as('expiresAt')
  })
    .from(owned)
    .where(
      eq(owned.id, notificationId)
    )

  await db.insert(drafts).select(source).onConflictDoNothing({ target: drafts.id })

  const result = await readTelegramDraft(db, userId, draftId)

  if (result.notificationId !== notificationId || result.message !== message) {
    throw createError({
      status: 409,
      statusText: 'Draft already started with different input'
    })
  }

  return result
}

interface ChangeAttempt {
  userId: string;
  draftId: string;
  attemptId: string;
  action: 'cancel' | 'restart';
}

export async function changeTelegramAttempt(db: Database, input: ChangeAttempt) {
  const { userId, draftId, attemptId, action } = input
  const scope = ownedDraft(db, userId, draftId)
  const current = and(scope, eq(drafts.attemptId, attemptId), ne(drafts.status, 'confirmed'))
  let expectedId = attemptId

  if (action === 'restart') {
    const attempt = await newAttempt()

    expectedId = attempt.attemptId

    await db
      .update(drafts)
      .set({
        ...attempt,
        status: 'waiting',
        senderId: null,
        candidate: null
      })
      .where(current)
  } else {
    await db
      .update(drafts)
      .set({
        status: 'cancelled',
        senderId: null,
        candidate: null
      })
      .where(
        and(
          current,
          inArray(drafts.status, liveStatuses),
          gt(drafts.expiresAt, sql`clock_timestamp()`)
        )
      )
  }

  const result = await readTelegramDraft(db, userId, draftId)

  if (result.attemptId !== expectedId || result.status === 'confirmed') {
    throw createError({
      status: 409,
      statusText: 'Attempt is no longer current'
    })
  }

  return result
}

interface TelegramClaim {
  token: string;
  senderId: string;
  botName: string;
}

/** Called only after the bot adapter authenticates a private Telegram update. */
export async function claimTelegramAttempt(db: Database, input: TelegramClaim) {
  const { token, senderId, botName } = input

  if (!/^[\w-]{43}$/u.test(token) || !/^[1-9]\d*$/u.test(senderId)) {
    return null
  }

  const tokenHash = createHash('sha256').update(token).digest('hex')

  const [claim] = await db
    .update(drafts)
    .set({
      status: 'choosing',
      senderId
    })
    .from(notifications)
    .innerJoin(streamers, eq(streamers.id, notifications.streamerId))
    .where(
      and(
        eq(drafts.notificationId, notifications.id),
        eq(streamers.userId, drafts.userId),
        eq(drafts.tokenHash, tokenHash),
        eq(drafts.botName, botName),
        gt(drafts.expiresAt, sql`clock_timestamp()`),
        or(
          eq(drafts.status, 'waiting'),
          and(
            eq(drafts.status, 'choosing'),
            eq(drafts.senderId, senderId)
          )
        )
      )
    )
    .returning({
      draftId: drafts.id,
      attemptId: drafts.attemptId,
      twitchChannel
    })

  return claim ?? null
}

export async function clearExpiredTelegramSenders(db: Database) {
  // A concurrent restart sets a fresh deadline, so this update skips the new attempt.
  await db
    .update(drafts)
    .set({ senderId: null })
    .where(
      and(
        isNotNull(drafts.senderId),
        lte(drafts.expiresAt, databaseNow)
      )
    )
}
