import * as v from 'valibot'

interface ChannelAdministratorRights {
  is_anonymous: boolean;
  can_manage_chat: boolean;
  can_delete_messages: boolean;
  can_manage_video_chats: boolean;
  can_restrict_members: boolean;
  can_promote_members: boolean;
  can_change_info: boolean;
  can_invite_users: boolean;
  can_post_stories: boolean;
  can_edit_stories: boolean;
  can_delete_stories: boolean;
  can_send_welcome_messages: boolean;
  can_post_messages: boolean;
}

interface RequestChannel {
  request_id: number;
  chat_is_channel: true;
  request_title: true;
  bot_administrator_rights?: ChannelAdministratorRights;
  user_administrator_rights?: ChannelAdministratorRights;
}

interface ChannelButton {
  text: string;
  request_chat: RequestChannel;
}

export interface TelegramChannelPickerKeyboard {
  keyboard: ChannelButton[][];
  resize_keyboard: boolean;
  one_time_keyboard: boolean;
}

interface PrivateMessage {
  botToken: string;
  chatId: number;
  text: string;
  keyboard?: TelegramChannelPickerKeyboard;
}

const sentMessage = v.object({
  ok: v.literal(true),
  result: v.object({ message_id: v.pipe(v.number(), v.integer()) })
})

const rejectedMessage = v.object({
  ok: v.literal(false),
  error_code: v.pipe(v.number(), v.integer()),
  parameters: v.optional(v.object({ retry_after: v.pipe(v.number(), v.safeInteger(), v.minValue(1)) }))
})

/** Use one Bot API call per webhook delivery so a failed delivery can be retried by Telegram. */
export async function sendPrivateMessage({ botToken, chatId, text, keyboard }: PrivateMessage) {
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`

  const body = JSON.stringify({
    chat_id: chatId,
    text,
    reply_markup: keyboard,
    link_preview_options: { is_disabled: true }
  })

  try {
    // oxlint-disable-next-line eslint/no-undef -- AbortSignal is available in Node.js and Workers.
    const signal = AbortSignal.timeout(5_000)

    const response = await globalThis.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,

      // Stop redirects on Workers without requiring the fetch_redirect_error flag.
      redirect: 'manual',
      signal
    })

    const payload: unknown = await response.json().catch(() => null)
    const sent = v.is(sentMessage, payload)

    if (response.ok && sent) {
      return { ok: true } as const
    }

    const parsedRejection = v.safeParse(rejectedMessage, payload)
    const rejection = parsedRejection.success ? parsedRejection.output : undefined
    const code = rejection?.error_code ?? response.status

    // A non-error response without a message ID leaves the send outcome unknown.
    const unconfirmedResponse = code < 400
    const retryable = response.status >= 500 || unconfirmedResponse || code === 408 || code === 429 || code >= 500

    return {
      ok: false,
      status: response.status,
      code,
      retryable,
      retryAfter: rejection?.parameters?.retry_after
    } as const
  } catch (error) {
    // Fetch errors can include the request URL, which contains the bot token.
    const errorName = error instanceof Error ? error.name : 'Unknown error'

    return {
      ok: false,
      errorName,
      retryable: true
    } as const
  }
}
