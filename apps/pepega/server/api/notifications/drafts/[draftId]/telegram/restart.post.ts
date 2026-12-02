import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import type { ApiRequestEvent } from '#shared/types/api-request'
import type { InferInput } from 'valibot'
import { attemptBody, prepareTelegramDraftResponse } from '~~/server/utils/telegram-draft-request'
import { changeTelegramAttempt } from '~~/server/utils/telegram-drafts'

export default defineEventHandler(async (
  event: ApiRequestEvent<{ body: InferInput<typeof attemptBody> }>
) => {
  const draftId = prepareTelegramDraftResponse(event)
  const { attemptId } = await readValidatedBody(event, attemptBody)
  const { db, userId } = event.context

  return changeTelegramAttempt(db, {
    userId,
    draftId,
    attemptId,
    action: 'restart'
  })
})
