import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, exists, gt, inArray, isNotNull, lte, ne, sql } from 'drizzle-orm'
import { createError, useRuntimeConfig } from 'nuxt/server'
import { decrypt, encrypt } from '@pepega/utils/crypto'
import { tables, type createDatabase } from './database'
import * as v from 'valibot'
import logger from './logger'
import { getValidatedEncryptionKey, getValidatedTelegramBotToken } from './validation'
import { telegramChannelId, verifyTelegramChannel } from '@pepega/telegram'
import { defaultAnnouncementMessage } from '~~/constants'
import type { TelegramAttemptStatus } from '@pepega/database/types'
import type { TelegramDraft } from '#shared/models/telegram-drafts'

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

export async function readTelegramDraft(db: Database, userId: string, draftId: string) : Promise<TelegramDraft> {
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
        pickerMessageId: null,
        lastSentUpdateId: null,
        candidate: null
      })
      .where(current)
  } else {
    await db
      .update(drafts)
      .set({
        status: 'cancelled',
        senderId: null,
        pickerMessageId: null,
        lastSentUpdateId: null,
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

export async function clearExpiredTelegramSenders(db: Database) {
  // A concurrent restart sets a fresh deadline, so this update skips the new attempt.
  await db
    .update(drafts)
    .set({
      senderId: null,
      pickerMessageId: null,
      lastSentUpdateId: null
    })
    .where(
      and(
        isNotNull(drafts.senderId),
        lte(drafts.expiresAt, databaseNow)
      )
    )
}

interface ConfirmDraft {
  userId: string;
  draftId: string;
  attemptId: string;
  candidateId: string;
  isActive: boolean;
}

export async function confirmTelegramDraft(db: Database, input: ConfirmDraft) {
  const { userId, draftId, attemptId, candidateId, isActive } = input
  const draft = await readTelegramDraft(db, userId, draftId)

  if (draft.attemptId !== attemptId || draft.candidate?.id !== candidateId) {
    throw createError({
      status: 409,
      statusText: 'Telegram selection has changed'
    })
  }

  if (draft.status === 'confirmed') {
    return draft
  }

  const selection = and(
    ownedDraft(db, userId, draftId),
    eq(drafts.attemptId, attemptId),
    eq(drafts.status, 'awaiting_confirmation'),
    sql`${drafts.candidate}->>'id' = ${candidateId}`,
    gt(drafts.expiresAt, sql`clock_timestamp()`)
  )

  const [actor] = await db.select({
    senderId: drafts.senderId,
    botName: drafts.botName
  })
    .from(drafts)
    .where(selection)

  const senderId = Number(actor?.senderId)

  if (!actor || !Number.isSafeInteger(senderId) || senderId < 1 || !v.is(telegramChannelId, draft.candidate.chatId)) {
    throw createError({
      status: 409,
      statusText: 'Telegram selection has expired'
    })
  }

  const message = draft.message || defaultAnnouncementMessage

  if (message.includes('\u0000') || !message.isWellFormed()) {
    throw createError({
      status: 422,
      statusText: 'Edit the draft to remove invalid characters'
    })
  }

  const botToken = getValidatedTelegramBotToken()

  const verified = await verifyTelegramChannel({
    botToken,
    botName: actor.botName,
    chatId: draft.candidate.chatId,
    senderId,
    installation: false
  })

  if (verified.kind === 'unavailable') {
    throw createError({
      status: 503,
      statusText: 'Telegram verification is not available'
    })
  }

  if (verified.kind === 'denied') {
    await db.update(drafts).set({ status: 'failed' }).where(selection)

    throw createError({
      status: 409,
      statusText: 'Telegram posting rights were lost'
    })
  }

  const { notificationDestinations: destinations, notificationProviders: providers } = tables

  const provider = db.$with('telegramProvider').as(
    db.select({ id: providers.id }).from(providers).where(eq(providers.type, 'telegram'))
  )

  const providerExists = db.select({ id: provider.id }).from(provider)

  const claimed = db.$with('confirmedDraft').as(
    db.update(drafts).set({
      status: 'confirmed',

      candidate: {
        id: candidateId,
        chatId: verified.chatId,
        title: verified.title,
        username: verified.username
      }
    })
      .where(and(selection, exists(providerExists)))
      .returning({ notificationId: drafts.notificationId })
  )

  // Upsert changes the address and text together. Existing pause flags are preserved.
  await db.execute(sql`
    with ${provider} as (${provider._.sql}), ${claimed} as (${claimed._.sql}),
    enabled as (
      update ${notifications}
      set "isActive" = true
      where "id" in (select "notificationId" from ${claimed})
        and ${isActive}
        and not exists (
          select 1 from ${destinations}
          where ${destinations.notificationId} = ${notifications.id}
            and ${destinations.providerId} in (select "id" from ${provider})
        )
    )
    insert into ${destinations}
      ("notificationId", "providerId", "message", "config", "telegramChatId", "telegramChannelTitle", "telegramChannelUsername")
    select "notificationId", ${provider.id}, ${message}, '{"type":"telegram"}'::jsonb,
      ${verified.chatId}, ${verified.title}, ${verified.username}
    from ${claimed} cross join ${provider}
    on conflict ("notificationId", "providerId") do update
    set "message" = excluded."message",
      "telegramChatId" = excluded."telegramChatId",
      "telegramChannelTitle" = excluded."telegramChannelTitle",
      "telegramChannelUsername" = excluded."telegramChannelUsername",
      "telegramAccessLost" = false
  `)

  const result = await readTelegramDraft(db, userId, draftId)

  if (result.status !== 'confirmed' || result.attemptId !== attemptId || result.candidate?.id !== candidateId) {
    throw createError({
      status: 409,
      statusText: 'Telegram selection changed before confirmation'
    })
  }

  return result
}
