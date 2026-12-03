export const sessionCookieName = 'pepeger'
export const defaultAnnouncementMessage = 'ЗАЙДИТЕ НА СТРИМ ПОЖАЛУЙСТА Я ПОДРУБИЛСЯ!'

// Admin check interval in milliseconds
export const adminCheckInterval = 60 * 60 * 1000

export const publicApiPaths = [
  '/api/oauth/twitch',
  '/api/user/logout'
] as const

export const webhooksWorkerBaseUrls = {
  development: 'http://localhost:8788',
  staging: 'https://pooque-staging.pepega.app',
  production: 'https://pooque.pepega.app'
} as const

export const kvStorageName = 'kv'

export const kvStorageKeys = {
  twitchAppAccessToken: 'twitchAppAccessToken'
}

export const limits = {
  notificationMessageLength: 500
}
