import * as v from 'valibot'
import { createError, defineEventHandler } from 'nuxt/server'
import { retryOwnedAnnouncement } from '@pepega/database/announcement-deliveries'
import { stringToIntegerSchema } from '~~/server/utils/validation'
import { parseRouterParams } from '~~/server/utils/request-validation'

const paramsSchema = v.object({ id: stringToIntegerSchema })

export default defineEventHandler(async (event) => {
  const { db, userId } = event.context
  const { id } = parseRouterParams(event, paramsSchema)
  const scheduled = await retryOwnedAnnouncement(db, userId, id)

  if (!scheduled) {
    throw createError({
      status: 409,
      statusText: 'Announcement is no longer available for retry'
    })
  }

  event.res.status = 204

  return null
})
