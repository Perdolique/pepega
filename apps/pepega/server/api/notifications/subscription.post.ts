import { defineEventHandler } from 'nuxt/server'
import { ensureStreamOnlineSubscription } from '~~/server/utils/twitch/event-sub/ensure-stream-online'

export default defineEventHandler((event) => {
  const { db, userId } = event.context

  return ensureStreamOnlineSubscription(db, userId)
})
