import { defineEventHandler } from 'nuxt/server'
import { prepareTelegramDraftResponse } from '~~/server/utils/telegram-draft-request'
import { readTelegramDraft } from '~~/server/utils/telegram-drafts'

export default defineEventHandler((event) => {
  const draftId = prepareTelegramDraftResponse(event)
  const { db, userId } = event.context

  return readTelegramDraft(db, userId, draftId)
})
