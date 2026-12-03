import type { ApiRequestEvent } from '#shared/types/api-request'
import { eq, sql } from 'drizzle-orm'
import * as v from 'valibot'
import { notificationEventTypeSchema } from '~~/server/utils/validation'
import type { NotificationModel } from '~~/shared/models/notifications'
import { tables } from '~~/server/utils/database'
import { createError, defineEventHandler, readValidatedBody } from 'nuxt/server'

const routeParamsSchema = v.object({
  eventType: notificationEventTypeSchema
})

export default defineEventHandler(async (
  event: ApiRequestEvent<{ body: v.InferInput<typeof routeParamsSchema> }>
) : Promise<NotificationModel> => {
  const { eventType } = await readValidatedBody(event, routeParamsSchema)
  const { userId, db } = event.context
  const { notifications, streamers } = tables

  const ownedRule = db.select({
    streamerId: streamers.id,
    eventType: sql<string>`${eventType}`.as('eventType')
  })
    .from(streamers)
    .where(eq(streamers.userId, userId))

  const [notification] = await db
    .insert(notifications)
    .select(ownedRule)
    .onConflictDoUpdate({
      target: [notifications.streamerId, notifications.eventType],
      set: { eventType }
    })
    .returning({
      id: notifications.id,
      isActive: notifications.isActive
    })

  if (notification === undefined) {
    throw createError({
      status: 404,
      statusText: 'Streamer not found'
    })
  }

  return notification
})
