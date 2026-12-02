import * as v from 'valibot'
import type { RequestEvent } from 'nuxt/server'
import { parseRouterParams } from './request-validation'

const uuidSchema = v.pipe(v.string(), v.uuid(), v.toLowerCase())
const draftParams = v.object({ draftId: uuidSchema })

export const attemptBody = v.strictObject({ attemptId: uuidSchema })

export function prepareTelegramDraftResponse(event: RequestEvent) {
  event.res.headers.set('Cache-Control', 'private, no-store')

  return parseRouterParams(event, draftParams).draftId
}
