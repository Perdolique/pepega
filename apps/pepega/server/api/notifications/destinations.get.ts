import type { ApiRequestEvent } from '#shared/types/api-request'
import { and, desc, eq, inArray } from 'drizzle-orm'
import * as v from 'valibot'
import type { NotificationDestinationModel } from '~~/shared/models/notifications'
import { tables } from '~~/server/utils/database'
import { stringToIntegerSchema } from '~~/server/utils/validation'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'

const routeParamsSchema = v.object({ notificationId: stringToIntegerSchema })

export default defineEventHandler(async (
  event: ApiRequestEvent<{ query: v.InferInput<typeof routeParamsSchema> }>
): Promise<NotificationDestinationModel[]> => {
  const { notificationId } = await getValidatedQuery(event, routeParamsSchema)
  const { userId, db } = event.context
  const { notifications, streamers, notificationDestinations: destinations, announcementDeliveries: deliveries } = tables

  const rows = await db.select({
    id: destinations.id,
    config: destinations.config,
    isActive: destinations.isActive,
    ruleActive: notifications.isActive,
    message: destinations.message,
    chatId: destinations.telegramChatId,
    title: destinations.telegramChannelTitle,
    username: destinations.telegramChannelUsername,
    accessLost: destinations.telegramAccessLost
  })
    .from(destinations)
    .innerJoin(notifications, eq(notifications.id, destinations.notificationId))
    .innerJoin(streamers, eq(streamers.id, notifications.streamerId))
    .where(and(eq(notifications.id, notificationId), eq(streamers.userId, userId)))

  if (rows.length === 0) {
    return []
  }

  const ownedIds = rows.map(({ id }) => id)

  const [delivery] = await db.select({
    id: deliveries.id,
    destinationId: deliveries.destinationId,
    status: deliveries.status,
    chatId: deliveries.telegramChatId,
    confirmedAt: deliveries.confirmedAt
  })
    .from(deliveries)
    .where(inArray(deliveries.destinationId, ownedIds))
    .orderBy(desc(deliveries.id))
    .limit(1)

  return rows.map(({ id, config, isActive, ruleActive, message, chatId, title, username, accessLost }) => {
    const canRetry = isActive && ruleActive && !accessLost && chatId !== null && chatId === delivery?.chatId &&
      (delivery.status === 'failed' || delivery.status === 'unknown')

    const lastDelivery = delivery?.destinationId === id ? {
      id: delivery.id,
      status: delivery.status,
      confirmedAt: delivery.confirmedAt?.toISOString() ?? null,
      canRetry
    } : undefined

    return {
      id,
      config,
      isActive,
      message,
      lastDelivery,

      connection: chatId !== null && title ? {
        type: 'confirmed',
        title,
        username,
        accessLost
      } : null
    }
  })
})
