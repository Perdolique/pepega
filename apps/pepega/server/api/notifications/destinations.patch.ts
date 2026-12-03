import type { ApiRequestEvent } from '#shared/types/api-request'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import * as v from 'valibot'
import { limits } from '~~/constants'
import { tables } from '~~/server/utils/database'
import { idNumberSchema } from '~~/server/utils/validation'
import { createError, defineEventHandler, readValidatedBody } from 'nuxt/server'

const destinationFields = {
  notificationId: idNumberSchema,
  destinationId: idNumberSchema
}

const bodySchema = v.union([
  v.strictObject({
    ...destinationFields,
    isActive: v.boolean()
  }),
  v.strictObject({
    ...destinationFields,
    message: v.pipe(v.string(), v.nonEmpty(), v.maxLength(limits.notificationMessageLength))
  })
])

export default defineEventHandler(async (event: ApiRequestEvent<{ body: v.InferInput<typeof bodySchema> }>) => {
  const body = await readValidatedBody(event, bodySchema)
  const { db, userId } = event.context
  const { notifications, streamers, notificationDestinations, notificationProviders } = tables
  const enabling = 'isActive' in body && body.isActive

  const owned = db.$with('ownedDestination').as(
    db.select({
      id: notificationDestinations.id,
      notificationId: notificationDestinations.notificationId
    })
      .from(notificationDestinations)
      .innerJoin(notifications, eq(notifications.id, notificationDestinations.notificationId))
      .innerJoin(streamers, eq(streamers.id, notifications.streamerId))
      .innerJoin(notificationProviders, eq(notificationProviders.id, notificationDestinations.providerId))
      .where(
        and(
          eq(notifications.id, body.notificationId),
          eq(notificationDestinations.id, body.destinationId),
          eq(notifications.eventType, 'stream.online'),
          eq(streamers.userId, userId),
          eq(notificationProviders.type, 'telegram'),
          isNotNull(notificationDestinations.telegramChatId),
          enabling ? eq(notificationDestinations.telegramAccessLost, false) : undefined
        )
      )
  )

  const destinationIds = db.select({ id: owned.id }).from(owned)
  const ownsDestination = inArray(notificationDestinations.id, destinationIds)
  let updated

  if ('isActive' in body) {
    // Delivery checks both flags. Update them together so older paused destinations can also resume.
    const ruleIds = db.select({ id: owned.notificationId }).from(owned)

    const rule = db.$with('updatedRule').as(
      db.update(notifications)
        .set({ isActive: body.isActive })
        .where(inArray(notifications.id, ruleIds))
        .returning({ id: notifications.id })
    )

    const updatedRuleIds = db.select({ id: rule.id }).from(rule)

    updated = await db.with(owned, rule)
      .update(notificationDestinations)
      .set({ isActive: body.isActive })
      .where(and(ownsDestination, inArray(notificationDestinations.notificationId, updatedRuleIds)))
      .returning({ id: notificationDestinations.id })
  } else {
    updated = await db.with(owned)
      .update(notificationDestinations)
      .set({ message: body.message })
      .where(ownsDestination)
      .returning({ id: notificationDestinations.id })
  }

  if (updated.length === 0) {
    throw createError({
      status: 404,
      statusText: 'Telegram destination not available'
    })
  }

  event.res.status = 204

  return null
})
