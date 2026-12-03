import * as v from 'valibot'
import type { NotificationEventType } from '~~/shared/models/notifications'

export const stringToIntegerSchema = v.pipe(
  v.string(),
  v.transform(Number),
  v.number(),
  v.integer(),
  v.minValue(1)
)

export const idNumberSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(1)
)

export const notificationEventTypeSchema = v.literal<NotificationEventType>('stream.online')

// Any string that is not empty
const envVariableStringSchema = v.pipe(
  v.string(),
  v.nonEmpty()
)

// WEBHOOK_BASE_URL
const webhookBaseUrlSchema = v.pipe(
  v.string(),
  v.transform((input) => new URL(input).origin)
)

export function getValidatedTwitchClientId() {
  const { success, output } = v.safeParse(envVariableStringSchema, process.env.OAUTH_TWITCH_CLIENT_ID)

  if (success === false) {
    throw new Error('Invalid Twitch Client ID')
  }

  return output
}

export function getValidatedTwitchClientSecret() {
  const { success, output } = v.safeParse(envVariableStringSchema, process.env.OAUTH_TWITCH_CLIENT_SECRET)

  if (success === false) {
    throw new Error('Invalid Twitch Client Secret')
  }

  return output
}

export function getValidatedEncryptionKey() {
  const { success, output } = v.safeParse(envVariableStringSchema, process.env.ENCRYPTION_KEY)

  if (success === false) {
    throw new Error('Invalid Encryption Key')
  }

  return output
}

export function getValidatedWebhookBaseUrl() {
  const { success, output } = v.safeParse(webhookBaseUrlSchema, process.env.WEBHOOK_BASE_URL)

  if (success === false) {
    throw new Error('Invalid Webhook Base URL')
  }

  return output
}

export function getValidatedTelegramBotToken() {
  const { success, output } = v.safeParse(envVariableStringSchema, process.env.TELEGRAM_BOT_TOKEN)

  if (success === false) {
    throw new Error('Invalid Telegram bot token')
  }

  return output
}
