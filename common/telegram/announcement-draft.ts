import * as v from 'valibot'

export const announcementEditorPath = '/settings/notifications/stream-online'
export const announcementDraftReturnPath = '/telegram/return'
export const announcementDraftIdSchema = v.pipe(v.string(), v.uuid(), v.toLowerCase())

export function parseAnnouncementDraftId(value: unknown) {
  const result = v.safeParse(announcementDraftIdSchema, value)

  return result.success ? result.output : undefined
}
