import * as v from 'valibot'
import type { RequestEvent } from 'nuxt/server'
import { parseRouterParams } from './request-validation'
import { announcementDraftIdSchema } from '@pepega/telegram/announcement-draft'

const draftParams = v.object({ draftId: announcementDraftIdSchema })

export const attemptBody = v.strictObject({ attemptId: announcementDraftIdSchema })

export function prepareTelegramDraftResponse(event: RequestEvent) {
  event.res.headers.set('Cache-Control', 'private, no-store')

  return parseRouterParams(event, draftParams).draftId
}
