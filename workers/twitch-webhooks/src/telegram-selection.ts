import { createDrizzle } from '@pepega/database/connection'
import { completeTelegramPickerRequest, readTelegramPickerRequest } from '@pepega/database/telegram-attempts'
import { sendPrivateMessage, telegramChannelId, verifyTelegramChannel } from '@pepega/telegram'
import { announcementDraftReturnPath } from '@pepega/telegram/announcement-draft'
import { HTTPError } from 'h3'
import * as v from 'valibot'
import logger from './logger'

const privateId = v.pipe(v.number(), v.safeInteger(), v.minValue(1))

const signedRequestId = v.pipe(v.number(), v.integer(), v.minValue(-2_147_483_647), v.maxValue(2_147_483_647),
  v.check((id) => id !== 0))

export const telegramPickerSelection = v.object({
  message: v.object({
    chat: v.object({
      type: v.literal('private'),
      id: privateId
    }),

    from: v.object({
      id: privateId,
      is_bot: v.literal(false)
    }),

    chat_shared: v.object({
      chat_id: telegramChannelId,
      request_id: signedRequestId
    })
  })
})

export async function handleTelegramPickerSelection(env: Env, { message }: v.InferOutput<typeof telegramPickerSelection>) {
  if (message.chat.id !== message.from.id) {
    return
  }

  const { TELEGRAM_BOT_NAME: botName, TELEGRAM_BOT_TOKEN: botToken, DATABASE_URL: databaseUrl } = env

  if (!botName || !botToken || !databaseUrl) {
    throw new HTTPError({ status: 503 })
  }

  const { chat_id: chatId, request_id: requestId } = message.chat_shared
  const senderId = message.from.id

  const request = {
    botName,
    senderId: String(senderId),
    requestId
  }

  const db = createDrizzle(databaseUrl, env.LOCAL_DATABASE === '1')
  const attempt = await readTelegramPickerRequest(db, request)

  if (!attempt) {
    return
  }

  const result = await verifyTelegramChannel({
    botName,
    botToken,
    chatId,
    senderId,
    installation: requestId > 0
  })

  if (result.kind === 'unavailable') {
    throw new HTTPError({ status: 503 })
  }

  const candidate = result.kind === 'verified'
    ? {
      id: crypto.randomUUID(),
      chatId,
      title: result.title,
      username: result.username
    }
    : null

  const saved = await completeTelegramPickerRequest(db, {
    ...request,
    attemptId: attempt.attemptId,
    candidate
  })

  if (!saved) {
    return
  }

  const returnUrl = new URL(announcementDraftReturnPath, env.PEPEGA_APP_ORIGIN)

  returnUrl.searchParams.set('draftId', attempt.draftId)

  const text = candidate
    ? `Selected ${candidate.title}. Return to Pepega to confirm the channel.`
    : 'Pepega could not verify posting rights for that channel. Return to your draft to try again.'

  const sent = await sendPrivateMessage({
    botToken,
    chatId: senderId,
    text: `${text}\n\n${returnUrl.href}`
  })

  if (!sent.ok) {
    logger.error('Failed to send Telegram picker result', sent)
  }
}
