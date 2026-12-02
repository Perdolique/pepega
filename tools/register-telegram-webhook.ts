import process from 'node:process'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

const targets = {
  staging: {
    username: 'pepega_app_test_bot',
    host: 'pooque-staging.pepega.app'
  },

  production: {
    username: 'pepega_app_bot',
    host: 'pooque.pepega.app'
  }
}

const allowedUpdates = ['message', 'my_chat_member']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function postJson(url: string, data: object, secret?: string) {
  const headers = new globalThis.Headers({ 'content-type': 'application/json' })

  if (secret !== undefined) {
    headers.set('x-telegram-bot-api-secret-token', secret)
  }

  const body = JSON.stringify(data)
  const signal = globalThis.AbortSignal.timeout(15_000)

  return await globalThis.fetch(url, {
    method: 'POST',
    headers,
    body,
    redirect: 'error',
    signal
  })
}

async function telegram(token: string, method: 'getMe' | 'getWebhookInfo' | 'setWebhook', body = {}) {
  let response: Response
  let payload: unknown

  try {
    const url = `https://api.telegram.org/bot${token}/${method}`

    response = await postJson(url, body)
    payload = await response.json()
  } catch {
    // Transport errors can include the Bot API URL and token.
    throw new Error(`Could not confirm ${method}. Check the webhook and retry.`)
  }

  if (!response.ok || !isObject(payload) || payload.ok !== true) {
    throw new Error(`Telegram rejected ${method} (HTTP ${response.status})`)
  }

  return payload.result
}

async function verifyWorker(url: string, secret: string) {
  let response: Response

  try {
    response = await postJson(url, {}, secret)
  } catch {
    throw new Error('Could not reach the webhook Worker. Check the deployment and retry.')
  }

  if (response.status !== 204) {
    throw new Error(`Webhook Worker returned HTTP ${response.status}. Check the deployment and its webhook secret.`)
  }
}

export async function registerTelegramWebhook(environment: keyof typeof targets, token: string, secret: string) {
  const { username, host } = targets[environment]
  const url = `https://${host}/telegram/webhook`

  if (!/^\d+:[\w-]+$/u.test(token)) {
    throw new Error('Invalid bot token format')
  }

  if (!/^[\w-]{1,256}$/u.test(secret)) {
    throw new Error('Invalid webhook secret format')
  }

  const bot = await telegram(token, 'getMe')

  if (!isObject(bot) || bot.is_bot !== true || typeof bot.username !== 'string'
    || bot.username.toLowerCase() !== username) {
    throw new Error(`The token must belong to @${username}`)
  }

  const existing = await telegram(token, 'getWebhookInfo')

  if (!isObject(existing) || (existing.url !== '' && existing.url !== url)) {
    throw new Error('Could not confirm that the bot is free to use this webhook. Check its current webhook before switching.')
  }

  await verifyWorker(url, secret)

  const registered = await telegram(token, 'setWebhook', {
    url,
    allowed_updates: allowedUpdates,
    secret_token: secret
  })

  if (registered !== true) {
    throw new Error('Telegram did not confirm the webhook change')
  }

  const info = await telegram(token, 'getWebhookInfo')
  const updates = isObject(info) ? info.allowed_updates : undefined

  if (!isObject(info) || info.url !== url || !Array.isArray(updates)
    || updates.length !== allowedUpdates.length || !allowedUpdates.every(update => updates.includes(update))) {
    throw new Error('The registered webhook or its update types do not match')
  }

  return `Verified @${username} webhook at ${url}`
}

async function readSecret(name: string, prompt: string) {
  const value = process.env[name]

  if (value) {
    return value
  }

  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    throw new Error(`Set ${name} or run the command in an interactive terminal for hidden input.`)
  }

  // Readline enters raw mode on a terminal. Discard its echo and print only the prompt.
  const mutedOutput = new Writable({
    write(_chunk, _encoding, done) {
      done()
    }
  })

  const input = createInterface({
    input: process.stdin,
    output: mutedOutput,
    terminal: true
  })

  try {
    process.stderr.write(prompt)

    const answer = await input.question('')

    return answer.trim()
  } finally {
    input.close()
    process.stderr.write('\n')
  }
}

async function main() {
  const environment = process.argv[2]

  if (process.argv.length !== 3 || (environment !== 'staging' && environment !== 'production')) {
    throw new Error('Usage: vp run telegram:register-webhook <staging|production>')
  }

  const token = await readSecret('TELEGRAM_BOT_TOKEN', 'Bot token: ')
  const secret = await readSecret('TELEGRAM_WEBHOOK_SECRET', 'Webhook secret: ')
  const result = await registerTelegramWebhook(environment, token, secret)

  globalThis.console.log(result)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    globalThis.console.error(error instanceof Error ? error.message : 'Webhook registration failed')

    process.exitCode = 1
  }
}
