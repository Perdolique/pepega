import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { once } from 'node:events'
import { claimTelegramAttempt, markTelegramUpdateSent } from '@pepega/database/telegram-attempts'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { StreamOnlineNotification } from '@pepega/twitch/models/event-sub'
import { encrypt } from '@pepega/utils/crypto'
import worker from '../app'
import { sendTelegramNotification } from '../utils/telegram'

const database = vi.hoisted(() => {
  const selectWhere = vi.fn<() => Promise<unknown[]>>()
  const finalJoin = { where: selectWhere }
  const secondJoin = { leftJoin: vi.fn(() => finalJoin) }

  const firstJoin = {
    where: selectWhere,
    leftJoin: vi.fn(() => secondJoin)
  }

  const select = vi.fn(() => ({
    from: vi.fn(() => ({ innerJoin: vi.fn(() => firstJoin) }))
  }))

  const updateWhere = vi.fn(async () => [])
  const updateSet = vi.fn(() => ({ where: updateWhere }))
  const update = vi.fn(() => ({ set: updateSet }))

  return {
    select,
    selectWhere,
    update,
    updateSet
  }
})

vi.mock(import('@pepega/database/connection'), async (importOriginal) => {
  const original = await importOriginal()

  return {
    ...original,
    createDrizzle: vi.fn().mockReturnValue(database)
  }
})

vi.mock(import('../utils/telegram'), () => ({
  sendTelegramNotification: vi.fn<typeof sendTelegramNotification>().mockResolvedValue(undefined)
}))

vi.mock(import('@pepega/database/telegram-attempts'), () => ({
  claimTelegramAttempt: vi.fn<typeof claimTelegramAttempt>(),
  markTelegramUpdateSent: vi.fn<typeof markTelegramUpdateSent>()
}))

const encryptionKey = 'webhook-test-encryption-key'
const webhookSecret = 'webhook-test-secret'
const messageId = 'message-123'
const messageTimestamp = '2026-10-04T12:00:00Z'

const env = {
  TWITCH_APP_SECRET: 'test-app-secret',
  TWITCH_CLIENT_ID: 'test-client-id',
  DATABASE_URL: 'postgres://test:test@localhost/test',
  LOCAL_DATABASE: '',
  ENCRYPTION_KEY: encryptionKey,
  PEPEGA_DEBUG: '',
  TELEGRAM_BOT_TOKEN: 'test-bot-token',
  TELEGRAM_BOT_NAME: '@pepega_app_test_bot',
  PEPEGA_APP_ORIGIN: 'https://pepega-staging.perdolique.workers.dev',
  TELEGRAM_WEBHOOK_SECRET: 'test-telegram-webhook-secret',

  get KV(): KVNamespace {
    throw new Error('Unexpected KV access in webhook test')
  }
} satisfies Env

function makeContext() {
  return {
    waitUntil: vi.fn<(promise: Promise<unknown>) => void>(),
    passThroughOnException: vi.fn(),
    abort: vi.fn(),
    props: undefined,

    mapVirtualHost(): string {
      throw new Error('Unexpected virtual host mapping in webhook test')
    },

    get exports(): ExecutionContext['exports'] {
      throw new Error('Unexpected worker exports access in webhook test')
    },

    get tracing(): ExecutionContext['tracing'] {
      throw new Error('Unexpected tracing access in webhook test')
    }
  } satisfies ExecutionContext
}

function makeRequest(messageType: string, body: string, path = '/online') {
  const signatureInput = `${messageId}${messageTimestamp}${body}`

  const signature = createHmac('sha256', webhookSecret)
    .update(signatureInput)
    .digest('hex')

  const url = `https://webhooks.example.test${path}`

  return new Request<unknown, IncomingRequestCfProperties>(url, {
    method: 'POST',

    headers: {
      'twitch-eventsub-message-type': messageType,
      'twitch-eventsub-message-id': messageId,
      'twitch-eventsub-message-timestamp': messageTimestamp,
      'twitch-eventsub-message-signature': `sha256=${signature}`
    },

    body
  })
}

async function fetchWorker(request: Request<unknown, IncomingRequestCfProperties>, context = makeContext()) {
  const response = await worker.fetch(request, env, context)

  return {
    response,
    context
  }
}

const notification = {
  subscription: {
    id: 'subscription-123',
    status: 'enabled',
    type: 'stream.online',
    version: '1',
    cost: 0,
    condition: { broadcaster_user_id: 'broadcaster-123' },

    transport: {
      method: 'webhook',
      callback: 'https://webhooks.example.test/online'
    },

    created_at: '2026-10-04T11:00:00Z'
  },

  event: {
    id: 'stream-123',
    broadcaster_user_id: 'broadcaster-123',
    broadcaster_user_login: 'streamer',
    broadcaster_user_name: 'Streamer',
    type: 'live',
    started_at: '2026-10-04T12:00:00Z'
  }
} satisfies StreamOnlineNotification

describe('twitch webhook worker HTTP contract', () => {
  beforeEach(() => {
    database.selectWhere.mockReset()
  })

  it('returns the exact challenge as plain text on an online subpath and activates the webhook', async () => {
    // Arrange
    const challenge = 'challenge-🍎\nsecond line'

    const body = JSON.stringify({
      challenge,

      subscription: {
        id: notification.subscription.id,
        condition: notification.subscription.condition
      }
    }, null, 2)

    const secretHash = await encrypt(webhookSecret, encryptionKey)

    database.selectWhere.mockResolvedValueOnce([{
      id: 'webhook-123',
      secretHash
    }])

    const request = makeRequest('webhook_callback_verification', body, '/online/twitch')

    // Act
    const { response, context } = await fetchWorker(request)
    const responseBuffer = await response.arrayBuffer()
    const responseBytes = new Uint8Array(responseBuffer)
    const encoder = new TextEncoder()
    const expectedBytes = encoder.encode(challenge)

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/plain')
    expect(responseBytes).toStrictEqual(expectedBytes)
    expect(database.updateSet).toHaveBeenCalledWith({ status: 'active' })
    expect(context.waitUntil).not.toHaveBeenCalled()
  })

  it('rejects a challenge with a bad signature without updating the webhook', async () => {
    // Arrange
    const body = JSON.stringify({
      challenge: 'challenge',

      subscription: {
        id: notification.subscription.id,
        condition: notification.subscription.condition
      }
    }, null, 2)

    const secretHash = await encrypt(webhookSecret, encryptionKey)

    database.selectWhere.mockResolvedValueOnce([{
      id: 'webhook-123',
      secretHash
    }])

    const request = makeRequest('webhook_callback_verification', body)

    request.headers.set('twitch-eventsub-message-signature', 'sha256=invalid')

    // Act
    const { response, context } = await fetchWorker(request)

    // Assert
    expect(response.status).toBe(403)
    expect(database.update).not.toHaveBeenCalled()
    expect(context.waitUntil).not.toHaveBeenCalled()
  })

  it('acknowledges a notification with empty 204 and sends Telegram in waitUntil', async () => {
    // Arrange
    const body = JSON.stringify(notification)
    const secretHash = await encrypt(webhookSecret, encryptionKey)
    const controller = new AbortController()

    onTestFinished(() => controller.abort())

    const webhookQuery = once(controller.signal, 'abort').then(() => [{
      streamerId: 'streamer-123',
      secretHash
    }])

    database.selectWhere
      .mockReturnValueOnce(webhookQuery)
      .mockResolvedValueOnce([{
        config: { type: 'telegram' },
        message: 'Streamer is online',
        telegramChatId: 'streamer_channel'
      }])

    const request = makeRequest('notification', body)

    // Act
    const { response, context } = await fetchWorker(request)
    const responseBody = await response.text()

    // Assert the acknowledgment arrives while the database query is still pending.
    expect(response.status).toBe(204)
    expect(responseBody).toBe('')
    expect(sendTelegramNotification).not.toHaveBeenCalled()
    expect(context.waitUntil).toHaveBeenCalledTimes(1)

    const task = context.waitUntil.mock.calls[0]?.[0]

    expect(task).toBeInstanceOf(Promise)

    controller.abort()

    await task

    // Assert
    expect(sendTelegramNotification).toHaveBeenCalledExactlyOnceWith({
      debug: false,
      chatId: 'streamer_channel',
      message: 'Streamer is online',
      botToken: env.TELEGRAM_BOT_TOKEN
    })
  })

  it.each([
    ['malformed JSON', '{invalid json'],
    ['a UTF-8 BOM before JSON', `\uFEFF${JSON.stringify(notification)}`]
  ])('returns 400 for %s without scheduling work', async (_case, body) => {
    // Arrange
    const request = makeRequest('notification', body)

    // Act
    const { response, context } = await fetchWorker(request)

    // Assert
    expect(response.status).toBe(400)
    expect(context.waitUntil).not.toHaveBeenCalled()
    expect(database.select).not.toHaveBeenCalled()
  })

  it('returns 404 outside the online route', async () => {
    // Arrange
    const request = new Request<unknown, IncomingRequestCfProperties>('https://webhooks.example.test/elsewhere')

    // Act
    const { response, context } = await fetchWorker(request)

    // Assert
    expect(response.status).toBe(404)
    expect(context.waitUntil).not.toHaveBeenCalled()
    expect(database.select).not.toHaveBeenCalled()
  })
})

describe('the Telegram channel picker', () => {
  const senderId = 2_500_000_001
  const updateId = 123

  const attempt = {
    draftId: '6a450da6-2a0a-4fb6-93b0-e863c3a26dc6',
    attemptId: 'attempt-id',
    pickerMessageId: 31,
    lastSentUpdateId: null,
    expiresAt: new Date('2026-01-01T00:05:00Z'),

    twitchChannel: {
      broadcasterId: '1',
      login: 'streamer',
      displayName: 'Streamer'
    }
  }

  function makeStartRequest() {
    const token = 'a'.repeat(43)

    const body = JSON.stringify({
      update_id: updateId,

      message: {
        message_id: attempt.pickerMessageId,

        chat: {
          id: senderId,
          type: 'private'
        },

        from: {
          id: senderId,
          is_bot: false
        },

        text: `/start ${token}`
      }
    })

    return new Request<unknown, IncomingRequestCfProperties>('https://webhooks.example.test/telegram/webhook', {
      method: 'POST',

      headers: {
        'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET,
        'content-type': 'application/json'
      },

      body
    })
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    onTestFinished(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    vi.mocked(claimTelegramAttempt).mockResolvedValue(attempt)
    vi.mocked(markTelegramUpdateSent).mockReset()
  })

  it('asks for posting rights only when installing the bot', async () => {
    // Arrange
    const telegramResponse = Response.json({
      ok: true,
      result: { message_id: 81 }
    })

    const send = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(telegramResponse)

    vi.stubGlobal('fetch', send)

    // Act
    const request = makeStartRequest()
    const { response } = await fetchWorker(request)

    // Assert
    expect(response.status).toBe(204)
    expect(send).toHaveBeenCalledTimes(1)

    const [url, init] = send.mock.calls[0] ?? []

    assert.ok(typeof init?.body === 'string')

    const body: unknown = JSON.parse(init.body)

    const postingRights = {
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

    const text = `Choose a Telegram channel for Streamer on Twitch. If Pepega is already an admin, tap “Bot already installed” to keep its current rights.\n\nReturn to draft: ${env.PEPEGA_APP_ORIGIN}/telegram/return?draftId=${attempt.draftId}`
    const sendMessageUrl = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`

    expect(url).toBe(sendMessageUrl)

    expect(body).toStrictEqual({
      chat_id: senderId,
      text,
      link_preview_options: { is_disabled: true },

      reply_markup: {
        keyboard: [
          [{
            text: 'Choose channel',

            request_chat: {
              request_id: 31,
              chat_is_channel: true,
              request_title: true,
              bot_administrator_rights: postingRights,

              user_administrator_rights: {
                ...postingRights,
                can_promote_members: true
              }
            }
          }],
          [{
            text: 'Bot already installed',

            request_chat: {
              request_id: -31,
              chat_is_channel: true,
              request_title: true
            }
          }]
        ],

        resize_keyboard: true,
        one_time_keyboard: true
      }
    })

    expect(markTelegramUpdateSent).toHaveBeenCalledTimes(1)
  })

  it.each([
    [429, 503, '5'],
    [403, 204, null]
  ])('handles a Telegram HTTP %s when sending the picker', async (status, webhookStatus, retryAfter) => {
    // Arrange
    const telegramResponse = Response.json({
      ok: false,
      error_code: status,
      parameters: { retry_after: 5 }
    }, { status })

    const send = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(telegramResponse)

    vi.stubGlobal('fetch', send)

    // Act
    const request = makeStartRequest()
    const { response } = await fetchWorker(request)

    // Assert
    expect(response.status).toBe(webhookStatus)
    expect(response.headers.get('retry-after')).toBe(retryAfter)
    expect(send).toHaveBeenCalledTimes(1)
    expect(markTelegramUpdateSent).not.toHaveBeenCalled()
  })

  it('acknowledges a confirmed send when recording it fails', async () => {
    const telegramResponse = Response.json({
      ok: true,
      result: { message_id: 81 }
    })

    const send = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(telegramResponse)

    vi.stubGlobal('fetch', send)
    vi.mocked(markTelegramUpdateSent).mockRejectedValueOnce(new Error('Database unavailable'))

    const request = makeStartRequest()
    const { response } = await fetchWorker(request)

    expect(response.status).toBe(204)
    expect(send).toHaveBeenCalledTimes(1)
    expect(markTelegramUpdateSent).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['fallback help', null, 5],
    ['expired picker', '2026-01-01T00:00:00Z', 5],
    ['picker expiring before Retry-After', '2026-01-01T00:00:04Z', 5]
  ])('acknowledges a failed send for %s without requesting a retry', async (_label, expiry, retryAfter) => {
    const telegramResponse = Response.json({
      ok: false,
      error_code: 429,
      parameters: { retry_after: retryAfter }
    }, { status: 429 })

    const send = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(telegramResponse)
    const expiresAt = expiry === null ? null : new Date(expiry)

    const claim = expiresAt === null ? null : {
      ...attempt,
      expiresAt
    }

    vi.stubGlobal('fetch', send)
    vi.mocked(claimTelegramAttempt).mockResolvedValueOnce(claim)

    const request = makeStartRequest()
    const { response } = await fetchWorker(request)

    expect(response.status).toBe(204)
    expect(response.headers.has('retry-after')).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
    expect(markTelegramUpdateSent).not.toHaveBeenCalled()
  })
})
