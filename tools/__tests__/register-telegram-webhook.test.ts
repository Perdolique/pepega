import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerTelegramWebhook } from '../register-telegram-webhook.ts'

const token = '123456:test-token'
const secret = 'test-secret'
const webhook = 'https://pooque-staging.pepega.app/telegram/webhook'

const verifiedInfo = {
  url: webhook,
  allowed_updates: ['message', 'my_chat_member']
}

function mockRegistration(workerStatus: number) {
  const bot = globalThis.Response.json({
    ok: true,

    result: {
      is_bot: true,
      username: 'pepega_app_test_bot'
    }
  })

  const existing = globalThis.Response.json({
    ok: true,
    result: { url: webhook }
  })

  const preflight = new globalThis.Response(null, { status: workerStatus })

  const registered = globalThis.Response.json({
    ok: true,
    result: true
  })

  const verified = globalThis.Response.json({
    ok: true,
    result: verifiedInfo
  })

  const mockFetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(bot)
    .mockResolvedValueOnce(existing)
    .mockResolvedValueOnce(preflight)
    .mockResolvedValueOnce(registered)
    .mockResolvedValueOnce(verified)

  vi.stubGlobal('fetch', mockFetch)

  return mockFetch
}

describe(registerTelegramWebhook, () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('leaves the existing Telegram subscription alone when the Worker rejects the secret', async () => {
    const mockFetch = mockRegistration(403)
    const result = registerTelegramWebhook('staging', token, secret)

    await expect(result).rejects.toThrow('Webhook Worker returned HTTP 403')
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })

  it('validates the selected Worker before registering the verified bot', async () => {
    const mockFetch = mockRegistration(204)
    const result = registerTelegramWebhook('staging', token, secret)

    await expect(result).resolves.toBe(`Verified @pepega_app_test_bot webhook at ${webhook}`)

    const preflightHeaders = new globalThis.Headers({
      'content-type': 'application/json',
      'x-telegram-bot-api-secret-token': secret
    })

    expect(mockFetch).toHaveBeenNthCalledWith(3, webhook, expect.objectContaining({
      method: 'POST',
      headers: preflightHeaders,
      body: '{}',
      redirect: 'error'
    }))

    const body = JSON.stringify({
      ...verifiedInfo,
      secret_token: secret
    })

    expect(mockFetch).toHaveBeenNthCalledWith(4, `https://api.telegram.org/bot${token}/setWebhook`, expect.objectContaining({
      method: 'POST',
      body
    }))

    expect(mockFetch).toHaveBeenCalledTimes(5)
  })
})
