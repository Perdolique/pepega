import * as v from 'valibot'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import type { ApiRequestEvent } from '#shared/types/api-request'
import { idNumberSchema } from '~~/server/utils/validation'
import { limits } from '~~/constants'
import { prepareTelegramDraftResponse } from '~~/server/utils/telegram-draft-request'
import { startTelegramDraft } from '~~/server/utils/telegram-drafts'

const bodySchema = v.strictObject({
  notificationId: v.pipe(idNumberSchema, v.maxValue(2_147_483_647)),
  message: v.pipe(v.string(), v.maxLength(limits.notificationMessageLength))
})

export default defineEventHandler(async (
  event: ApiRequestEvent<{ body: v.InferInput<typeof bodySchema> }>
) => {
  const draftId = prepareTelegramDraftResponse(event)
  const { notificationId, message } = await readValidatedBody(event, bodySchema)
  const { db, userId } = event.context

  return startTelegramDraft(db, {
    userId,
    draftId,
    notificationId,
    message
  })
})
