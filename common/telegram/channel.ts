import * as v from 'valibot'
import { callTelegram } from './bot-api'

const userId = v.pipe(v.number(), v.safeInteger(), v.minValue(1))

export const telegramChannelId = v.pipe(v.number(), v.safeInteger(), v.maxValue(-1))

const bot = v.object({
  id: userId,
  is_bot: v.literal(true),
  username: v.string()
})

const channel = v.object({
  id: telegramChannelId,
  type: v.literal('channel'),
  title: v.pipe(v.string(), v.nonEmpty()),
  username: v.optional(v.string())
})

const member = v.object({
  status: v.string(),
  can_post_messages: v.optional(v.boolean()),
  can_promote_members: v.optional(v.boolean())
})

interface VerifyChannel {
  botToken: string;
  botName: string;
  chatId: number;
  senderId: number;
  installation: boolean;
}

export async function verifyTelegramChannel({ botToken, botName, chatId, senderId, installation }: VerifyChannel) {
  const identity = await callTelegram(botToken, 'getMe', {})

  if (identity.kind !== 'success') {
    return { kind: 'unavailable' } as const
  }

  const account = v.safeParse(bot, identity.result)

  if (!account.success || `@${account.output.username}`.toLowerCase() !== botName.toLowerCase()) {
    return { kind: 'unavailable' } as const
  }

  const chat = { chat_id: chatId }

  const [metadata, botMembership, senderMembership] = await Promise.all([
    callTelegram(botToken, 'getChat', chat),
    callTelegram(botToken, 'getChatMember', {
      chat_id: chatId,
      user_id: account.output.id
    }),
    callTelegram(botToken, 'getChatMember', {
      chat_id: chatId,
      user_id: senderId
    })
  ])

  if ([metadata, botMembership, senderMembership].some((result) =>
    result.kind === 'unknown' || (result.kind === 'rejected' && result.retryable)
  )) {
    return { kind: 'unavailable' } as const
  }

  if (metadata.kind !== 'success' || botMembership.kind !== 'success' || senderMembership.kind !== 'success') {
    return { kind: 'denied' } as const
  }

  const target = v.safeParse(channel, metadata.result)
  const botRights = v.safeParse(member, botMembership.result)
  const senderRights = v.safeParse(member, senderMembership.result)

  if (!target.success || target.output.id !== chatId || !botRights.success || !senderRights.success) {
    return { kind: 'denied' } as const
  }

  const automatedPosting = botRights.output.status === 'administrator' && botRights.output.can_post_messages
  const rights = senderRights.output

  const authorisedSender = rights.status === 'creator' ||
    (rights.status === 'administrator' && rights.can_post_messages && (!installation || rights.can_promote_members))

  if (!automatedPosting || !authorisedSender) {
    return { kind: 'denied' } as const
  }

  return {
    kind: 'verified',
    chatId,
    title: target.output.title,
    username: target.output.username ?? null
  } as const
}
