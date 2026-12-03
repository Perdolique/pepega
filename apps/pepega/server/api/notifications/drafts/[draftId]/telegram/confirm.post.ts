import * as v from 'valibot'
import { announcementDraftIdSchema } from '@pepega/telegram/announcement-draft'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { prepareTelegramDraftResponse } from '~~/server/utils/telegram-draft-request'
import { confirmTelegramDraft } from '~~/server/utils/telegram-drafts'
import { ensureStreamOnlineSubscription } from '~~/server/utils/twitch/event-sub/ensure-stream-online'
import logger from '~~/server/utils/logger'

const bodySchema = v.strictObject({
  attemptId: announcementDraftIdSchema,
  candidateId: announcementDraftIdSchema,
  isActive: v.optional(v.boolean(), false)
})

export default defineEventHandler(async (event) => {
  const draftId = prepareTelegramDraftResponse(event)
  const { db, userId } = event.context
  const body = await readValidatedBody(event, bodySchema)

  const draft = await confirmTelegramDraft(db, {
    userId,
    draftId,
    ...body
  })

  if (body.isActive) {
    try {
      await ensureStreamOnlineSubscription(db, userId)
    } catch (error) {
      // The confirmed connection is durable. Settings offer a separate Twitch retry if needed.
      logger.error('Could not prepare Twitch delivery after confirmation', error)
    }
  }

  return draft
})
