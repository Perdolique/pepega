import { createHash, timingSafeEqual } from 'node:crypto'
import { createDrizzle } from '@pepega/database/connection'
import { claimTelegramAttempt, markTelegramUpdateSent } from '@pepega/database/telegram-attempts'
import { sendPrivateMessage, type TelegramChannelPickerKeyboard } from '@pepega/telegram'
import { announcementDraftReturnPath } from '@pepega/telegram/announcement-draft'
import { defineHandler, HTTPError, noContent, readBody } from 'h3'
import * as v from 'valibot'
import logger from './logger'
import { handleTelegramPickerSelection, telegramPickerSelection } from './telegram-selection'

const webhookSecretPattern = /^[\w-]{1,256}$/u
const botNamePattern = /^@[a-z\d_]+$/iu
const startCommand = /^\/start(?:\s+(\S+))?\s*$/u
const positiveId = v.pipe(v.number(), v.safeInteger(), v.minValue(1))

const privateMessageUpdate = v.object({
  update_id: positiveId,

  message: v.object({
    message_id: v.pipe(positiveId, v.maxValue(2_147_483_647)),
    text: v.string(),

    chat: v.object({
      type: v.literal('private'),
      id: positiveId
    }),

    from: v.object({
      id: positiveId,
      is_bot: v.literal(false)
    })
  })
})

const botPostingRights = {
  is_anonymous: false,
  can_manage_chat: true,
  can_delete_messages: false,
  can_manage_video_chats: false,
  can_restrict_members: false,
  can_promote_members: false,
  can_change_info: false,
  can_invite_users: false,
  can_post_stories: false,
  can_edit_stories: false,
  can_delete_stories: false,
  can_send_welcome_messages: false,
  can_post_messages: true
}

const userPostingRights = {
  ...botPostingRights,
  can_promote_members: true
}

function pickerKeyboard(messageId: number): TelegramChannelPickerKeyboard {
  return {
    keyboard: [
      [{
        text: 'Choose channel',

        request_chat: {
          request_id: messageId,
          chat_is_channel: true,
          request_title: true,
          bot_administrator_rights: botPostingRights,
          user_administrator_rights: userPostingRights
        }
      }],
      [{
        text: 'Bot already installed',

        request_chat: {
          request_id: -messageId,
          chat_is_channel: true,
          request_title: true
        }
      }]
    ],

    resize_keyboard: true,
    one_time_keyboard: true
  }
}

function hasExpectedSecret(provided: string, expected: string) {
  const providedHash = createHash('sha256').update(provided).digest()
  const expectedHash = createHash('sha256').update(expected).digest()

  return timingSafeEqual(providedHash, expectedHash)
}

function authenticateTelegramWebhook(providedSecret: string | null, expectedSecret: string | undefined) {
  if (!expectedSecret || !webhookSecretPattern.test(expectedSecret)) {
    throw new HTTPError({ status: 503 })
  }

  if (providedSecret === null || !hasExpectedSecret(providedSecret, expectedSecret)) {
    throw new HTTPError({ status: 403 })
  }
}

function retryBeforeExpiry(expiresAt: Date, retryAfter?: number) {
  const nextRetryAt = Date.now() + (retryAfter ?? 0) * 1_000

  if (nextRetryAt < expiresAt.getTime()) {
    const delay = retryAfter === undefined ? undefined : String(retryAfter)
    const headers = delay === undefined ? undefined : { 'retry-after': delay }

    throw new HTTPError({
      status: 503,
      headers
    })
  }
}

async function handleTelegramStart(env: Env, update: v.InferOutput<typeof privateMessageUpdate>) {
  const { update_id: updateId, message } = update
  const command = startCommand.exec(message.text)

  if (!command || message.chat.id !== message.from.id) {
    return noContent()
  }

  const { TELEGRAM_BOT_NAME: botName, TELEGRAM_BOT_TOKEN: botToken, DATABASE_URL: databaseUrl } = env

  if (!botName || !botNamePattern.test(botName) || !botToken || !databaseUrl) {
    throw new HTTPError({ status: 503 })
  }

  const token = command[1]
  const senderId = String(message.from.id)
  const db = createDrizzle(databaseUrl, env.LOCAL_DATABASE === '1')
  let claim = null

  if (token) {
    claim = await claimTelegramAttempt(db, {
      token,
      senderId,
      botName,
      messageId: message.message_id
    })
  }

  if (claim && claim.lastSentUpdateId !== null && claim.lastSentUpdateId >= updateId) {
    return noContent()
  }

  let text = 'Open your announcement draft in Pepega and start a new Telegram connection.'
  let keyboard: TelegramChannelPickerKeyboard | undefined

  if (claim) {
    const channelName = claim.twitchChannel.displayName || claim.twitchChannel.login || claim.twitchChannel.broadcasterId
    const returnUrl = new URL(announcementDraftReturnPath, env.PEPEGA_APP_ORIGIN)

    returnUrl.searchParams.set('draftId', claim.draftId)

    text = `Choose a Telegram channel for ${channelName} on Twitch. If Pepega is already an admin, tap “Bot already installed” to keep its current rights.\n\nReturn to draft: ${returnUrl.href}`
    keyboard = pickerKeyboard(claim.pickerMessageId)
  }

  const sent = await sendPrivateMessage({
    botToken,
    chatId: message.chat.id,
    text,
    keyboard
  })

  if (!sent.ok) {
    logger.error('Failed to send Telegram connection message', sent)

    if (sent.retryable && claim) {
      retryBeforeExpiry(claim.expiresAt, sent.retryAfter)
    }
  } else if (claim) {
    try {
      await markTelegramUpdateSent(db, {
        attemptId: claim.attemptId,
        senderId,
        botName,
        updateId
      })
    } catch (error) {
      logger.error('Failed to record confirmed Telegram delivery', error)
    }
  }

  return noContent()
}

export const telegramWebhookHandler = defineHandler(async (event) => {
  const { env } = event.context.cloudflare
  const providedSecret = event.req.headers.get('x-telegram-bot-api-secret-token')

  authenticateTelegramWebhook(providedSecret, env.TELEGRAM_WEBHOOK_SECRET)

  const body: unknown = await readBody(event)
  const selection = v.safeParse(telegramPickerSelection, body)

  if (selection.success) {
    await handleTelegramPickerSelection(env, selection.output)

    return noContent()
  }

  const update = v.safeParse(privateMessageUpdate, body)

  if (!update.success) {
    return noContent()
  }

  return handleTelegramStart(env, update.output)
})
