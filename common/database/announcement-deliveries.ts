import { and, eq, lt, sql } from 'drizzle-orm'
import { tables, type createDrizzle } from './connection'

type Database = ReturnType<typeof createDrizzle>

const { announcementDeliveries: deliveries, notifications, notificationDestinations: destinations, notificationProviders } = tables

export async function recordStreamAnnouncement(db: Database, streamerId: number, streamId: string) {
  // A skipped row prevents a repeated Twitch event from sending after a resume or reconnect.
  await db.execute(sql`
    insert into ${deliveries}
      ("streamerId", "streamId", "destinationId", "telegramChatId", "message", "status")
    select ${streamerId}, ${streamId}, ${destinations.id}, ${destinations.telegramChatId}, ${destinations.message},
      case when ${notifications.isActive} and ${destinations.isActive}
        and ${destinations.telegramChatId} is not null and not ${destinations.telegramAccessLost}
        then 'pending' else 'skipped' end
    from (select ${streamerId}::integer as id) streamer
    left join ${notifications} on ${notifications.streamerId} = streamer.id
      and ${notifications.eventType} = 'stream.online'
    left join ${notificationProviders} on ${notificationProviders.type} = 'telegram'
    left join ${destinations} on ${destinations.notificationId} = ${notifications.id}
      and ${destinations.providerId} = ${notificationProviders.id}
    on conflict ("streamerId", "streamId") do nothing
  `)
}

const stillEnabled = sql`exists (
  select 1 from ${destinations}
  join ${notifications} on ${notifications.id} = ${destinations.notificationId}
  where ${destinations.id} = ${deliveries.destinationId}
    and ${destinations.telegramChatId} = ${deliveries.telegramChatId}
    and ${notifications.isActive} and ${destinations.isActive} and not ${destinations.telegramAccessLost}
)`

export async function recoverInterruptedAnnouncements(db: Database) {
  // The process may have stopped after Telegram accepted the request. Do not send it again automatically.
  await db.update(deliveries)
    .set({ status: 'unknown' })
    .where(and(eq(deliveries.status, 'sending'), lt(deliveries.claimedAt, sql`now() - interval '2 minutes'`)))
}

export async function claimDueAnnouncements(db: Database, streamerId?: number) {
  const scope = streamerId === undefined ? sql`true` : eq(deliveries.streamerId, streamerId)

  const due = db.select({ id: deliveries.id })
    .from(deliveries)
    .where(and(eq(deliveries.status, 'pending'), lt(deliveries.nextAttemptAt, sql`clock_timestamp()`), scope))
    .orderBy(deliveries.nextAttemptAt, deliveries.id)
    .limit(10)
    .for('update', { skipLocked: true })

  const pending = db.$with('dueAnnouncements').as(due)
  const jobId = db.select({ id: pending.id }).from(pending)

  return db.with(pending).update(deliveries)
    .set({
      status: sql`case when ${stillEnabled} then 'sending' else 'skipped' end`,
      attempts: sql`${deliveries.attempts} + 1`,
      claimedAt: sql`clock_timestamp()`
    })
    .where(sql`${deliveries.id} in (${jobId})`)
    .returning({
      id: deliveries.id,
      attempts: deliveries.attempts,
      status: deliveries.status,
      chatId: deliveries.telegramChatId,
      message: deliveries.message
    })
}

export type AnnouncementOutcome = {
  status: 'sent';
  messageId: number;
} | {
  status: 'pending';
  retryAfter: number;
} | {
  status: 'failed';
  lostAccess: boolean;
} | {
  status: 'unknown';
}

export async function finishAnnouncement(db: Database, job: { id: number; attempts: number }, result: AnnouncementOutcome) {
  const { status } = result

  const completed = await db.update(deliveries)
    .set({
      status,
      telegramMessageId: status === 'sent' ? result.messageId : null,
      confirmedAt: status === 'sent' ? sql`clock_timestamp()` : null,
      nextAttemptAt: status === 'pending' ? sql`clock_timestamp() + ${result.retryAfter} * interval '1 second'` : sql`clock_timestamp()`
    })
    .where(and(eq(deliveries.id, job.id), eq(deliveries.attempts, job.attempts), eq(deliveries.status, 'sending')))
    .returning({
      destinationId: deliveries.destinationId,
      telegramChatId: deliveries.telegramChatId
    })

  const delivery = completed[0]

  if (status === 'failed' && result.lostAccess && delivery?.destinationId && delivery.telegramChatId !== null) {
    await db.update(destinations)
      .set({ telegramAccessLost: true })
      .where(and(eq(destinations.id, delivery.destinationId), eq(destinations.telegramChatId, delivery.telegramChatId)))
  }
}

export async function retryOwnedAnnouncement(db: Database, userId: string, id: number) {
  const owned = sql`exists (
    select 1 from ${tables.streamers}
    where ${tables.streamers.id} = ${deliveries.streamerId} and ${tables.streamers.userId} = ${userId}
  )`

  const [delivery] = await db.update(deliveries)
    .set({
      status: 'pending',
      attempts: 0,
      nextAttemptAt: sql`clock_timestamp()`,
      claimedAt: null
    })
    .where(and(
      eq(deliveries.id, id),
      sql`${deliveries.status} in ('unknown', 'failed')`,
      owned,
      stillEnabled
    ))
    .returning({ id: deliveries.id })

  return delivery
}
