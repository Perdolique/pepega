import { createHash } from 'node:crypto'
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import { tables, type createDrizzle } from './connection'

type Database = ReturnType<typeof createDrizzle>

const { telegramConnectionDrafts: drafts, notifications, streamers } = tables

interface TelegramClaim {
  token: string;
  senderId: string;
  botName: string;
  messageId: number;
}

/** Call only after authenticating the private Telegram update. */
export async function claimTelegramAttempt(db: Database, input: TelegramClaim) {
  const { token, senderId, botName, messageId } = input

  if (!/^[\w-]{43}$/u.test(token) || !/^[1-9]\d*$/u.test(senderId)) {
    return null
  }

  if (!Number.isInteger(messageId) || messageId < 1 || messageId > 2_147_483_647) {
    return null
  }

  const tokenHash = createHash('sha256').update(token).digest('hex')

  // The first private message fixes both request IDs for the lifetime of the attempt.
  const pickerMessageId = sql<number>`coalesce(${drafts.pickerMessageId}, ${messageId})`

  const [claim] = await db
    .update(drafts)
    .set({
      status: 'choosing',
      senderId,
      pickerMessageId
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
      pickerMessageId,
      lastSentUpdateId: drafts.lastSentUpdateId,
      expiresAt: drafts.expiresAt,

      twitchChannel: {
        broadcasterId: streamers.broadcasterId,
        login: streamers.login,
        displayName: streamers.displayName
      }
    })

  return claim ?? null
}

interface SentTelegramUpdate {
  attemptId: string;
  senderId: string;
  botName: string;
  updateId: number;
}

export async function markTelegramUpdateSent(db: Database, input: SentTelegramUpdate) {
  const { attemptId, senderId, botName, updateId } = input

  // Concurrent sends may finish out of order. Keep the latest successful update.
  await db
    .update(drafts)
    .set({ lastSentUpdateId: updateId })
    .where(
      and(
        eq(drafts.attemptId, attemptId),
        eq(drafts.senderId, senderId),
        eq(drafts.botName, botName),
        eq(drafts.status, 'choosing'),
        gt(drafts.expiresAt, sql`clock_timestamp()`),
        or(isNull(drafts.lastSentUpdateId), lt(drafts.lastSentUpdateId, updateId))
      )
    )
}
