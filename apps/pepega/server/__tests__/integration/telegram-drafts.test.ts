import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import { promisify } from 'node:util'
import { neonConfig } from '@neondatabase/serverless'
import { createApp, createRouter, toNodeListener } from '@nuxt/nitro-server/h3'
import { eq, inArray, sql } from 'drizzle-orm'
import { defineEventHandler, getRouterParam } from 'nuxt/server'
import * as v from 'valibot'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { toTestHandler } from '~~/test-utils/portable-handler'
import cancelDraftHandler from '../../api/notifications/drafts/[draftId]/telegram/cancel.post'
import readDraftHandler from '../../api/notifications/drafts/[draftId]/telegram/index.get'
import startDraftHandler from '../../api/notifications/drafts/[draftId]/telegram/index.put'
import restartDraftHandler from '../../api/notifications/drafts/[draftId]/telegram/restart.post'
import apiSessionCheck from '../../middleware/1.api-session-check'
import databaseMiddleware from '../../middleware/2.database'
import { createDatabase, tables } from '../../utils/database'
import { updateAppSession } from '../../utils/session'
import { claimTelegramAttempt, clearExpiredTelegramSenders } from '../../utils/telegram-drafts'

const { botName } = vi.hoisted(() => ({ botName: '@pepega_app_test_bot' }))
const encryptionKey = 'telegram-draft-integration-encryption-key'
const fiveMinutes = 300_000

vi.mock(import('nuxt/server'), async (importOriginal) => {
  const nuxt = await importOriginal()

  // The standalone portable runtime has no Nuxt build to inject this configuration.
  return {
    ...nuxt,

    useRuntimeConfig: () => {
      const config = nuxt.useRuntimeConfig()

      return {
        ...config,
        public: { telegramBotName: botName }
      }
    }
  }
})

const draftResponseFields = v.looseObject({
  attemptId: v.pipe(v.string(), v.uuid()),
  draftId: v.pipe(v.string(), v.uuid()),
  expiresAt: v.string(),
  message: v.string(),
  startUrl: v.nullable(v.string())
})

function parseStartLink(startUrl: string | null) {
  assert.ok(startUrl, 'A pending draft should have a start link')

  const url = new URL(startUrl)
  const token = url.searchParams.get('start')

  assert.ok(token, 'The start link should include a Telegram token')

  return {
    url,
    token
  }
}

function expectFiveMinuteDeadline(expiresAt: string, before: number, after: number) {
  const deadline = Date.parse(expiresAt)

  expect(deadline).toBeGreaterThanOrEqual(before + fiveMinutes)
  expect(deadline).toBeLessThanOrEqual(after + fiveMinutes)
}

describe('the Telegram draft API with PostgreSQL', () => {
  const ownerId = randomUUID()
  const otherId = randomUUID()
  const userIds: string[] = [ownerId, otherId]

  const twitchChannel = {
    broadcasterId: '182070532',
    login: 'telegram_draft_owner',
    displayName: 'Telegram Draft Owner'
  }

  const message = 'We are live with a new announcement'
  const originalNeonEndpoint = neonConfig.fetchEndpoint
  let baseUrl: URL
  let server: Server | undefined
  let db: ReturnType<typeof createDatabase>
  let cleanup: (() => Promise<void>) | undefined
  let notificationId: number
  let otherNotificationId: number
  let activeDelivery: Awaited<ReturnType<typeof readActiveDelivery>>
  let ownerCookie: string
  let secondOwnerCookie: string
  let otherCookie: string

  async function login(userId: string) {
    const path = `/test-session/${userId}`
    const url = new URL(path, baseUrl)
    const response = await fetch(url, { method: 'POST' })
    const setCookies = response.headers.getSetCookie()
    const sessionCookie = setCookies.at(-1)
    const cookie = sessionCookie?.split(';')[0]

    expect(response.status).toBe(204)

    assert.ok(cookie, 'The test session should set a cookie')

    return cookie
  }

  function requestDraft(draftId: string, route: '' | '/cancel' | '/restart', init?: RequestInit) {
    const path = `/api/notifications/drafts/${draftId}/telegram${route}`
    const url = new URL(path, baseUrl)

    return fetch(url, init)
  }

  function requestWithBody(cookie: string, body: object, method: 'PUT' | 'POST' = 'PUT'): RequestInit {
    const json = JSON.stringify(body)

    return {
      method,

      headers: {
        cookie,
        'content-type': 'application/json'
      },

      body: json
    }
  }

  async function readSuccess(response: Response) {
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')

    const body: unknown = await response.json()

    return v.parse(draftResponseFields, body)
  }

  async function readDatabaseTime() {
    const result = await db.execute(sql`select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as milliseconds`)
    const milliseconds = result.rows[0]?.milliseconds

    assert.ok(typeof milliseconds === 'number', 'PostgreSQL should return its clock in milliseconds')

    return milliseconds
  }

  async function readActiveDelivery() {
    const delivery = await db.query.notificationDestinations.findMany({
      where: {
        notificationId
      },

      with: {
        notification: true,
        provider: true,
        telegramChannel: true
      }
    })

    return delivery
  }

  async function expectActiveDeliveryUnchanged() {
    const delivery = await readActiveDelivery()

    expect(delivery).toStrictEqual(activeDelivery)
  }

  async function readDraftSender(draftId: string) {
    const draft = await db.query.telegramConnectionDrafts.findFirst({
      columns: {
        senderId: true
      },

      where: {
        id: draftId
      }
    })

    assert.ok(draft, 'The fixture draft should exist')

    return draft.senderId
  }

  beforeAll(async () => {
    // oxlint-disable-next-line node/no-process-env
    const databaseUrl = process.env.PEPEGA_TELEGRAM_TEST_DATABASE_URL

    // oxlint-disable-next-line node/no-process-env
    const neonEndpoint = process.env.PEPEGA_TELEGRAM_TEST_NEON_ENDPOINT

    assert.ok(databaseUrl && neonEndpoint, 'Set PEPEGA_TELEGRAM_TEST_DATABASE_URL and PEPEGA_TELEGRAM_TEST_NEON_ENDPOINT')

    const testDatabase = new URL(databaseUrl)
    const endpoint = new URL(neonEndpoint)
    const databaseName = 'pepega_telegram_integration'

    assert.equal(testDatabase.pathname, `/${databaseName}`)
    assert.equal(endpoint.origin, `http://127.0.0.1:${endpoint.port}`)
    assert.equal(endpoint.pathname, '/sql')

    vi.stubEnv('DATABASE_URL', databaseUrl)
    vi.stubEnv('LOCAL_DATABASE', undefined)
    vi.stubEnv('SESSION_SECRET', 'telegram-draft-integration-session-secret')
    vi.stubEnv('ENCRYPTION_KEY', encryptionKey)

    neonConfig.fetchEndpoint = neonEndpoint
    db = createDatabase()

    const connected = await db.execute(sql`select current_database() as name`)

    assert.equal(connected.rows[0]?.name, databaseName)

    cleanup = async () => {
      await db.delete(tables.streamers).where(inArray(tables.streamers.userId, userIds))
      await db.delete(tables.users).where(inArray(tables.users.id, userIds))
    }

    await db.insert(tables.users).values([
      {
        id: ownerId,
        isStreamer: true
      },
      {
        id: otherId,
        isStreamer: true
      }
    ])

    const streamers = await db.insert(tables.streamers).values([
      {
        ...twitchChannel,
        userId: ownerId
      },
      {
        broadcasterId: '49416080',
        login: 'other_draft_streamer',
        userId: otherId
      }
    ]).returning({
      id: tables.streamers.id,
      userId: tables.streamers.userId
    })

    const ownerStreamer = streamers.find(({ userId }) => userId === ownerId)
    const otherStreamer = streamers.find(({ userId }) => userId === otherId)

    assert.ok(ownerStreamer && otherStreamer, 'Both fixture streamers should exist')

    const notifications = await db.insert(tables.notifications).values([
      {
        streamerId: ownerStreamer.id,
        eventType: 'stream.online'
      },
      {
        streamerId: otherStreamer.id,
        eventType: 'stream.online'
      }
    ]).returning({
      id: tables.notifications.id,
      streamerId: tables.notifications.streamerId
    })

    const notification = notifications.find(({ streamerId }) => streamerId === ownerStreamer.id)
    const otherNotification = notifications.find(({ streamerId }) => streamerId === otherStreamer.id)

    assert.ok(notification && otherNotification, 'Both fixture announcements should exist')

    notificationId = notification.id
    otherNotificationId = otherNotification.id

    const provider = await db.query.notificationProviders.findFirst({
      where: {
        type: 'telegram'
      }
    })

    assert.ok(provider, 'Apply the repository database migrations before running the integration suite')

    const [channel] = await db.insert(tables.telegramChannels).values({
      userId: ownerId,
      chatId: `@fixture_${ownerId}`,
      isVerified: true
    }).returning({ id: tables.telegramChannels.id })

    assert.ok(channel, 'The active Telegram channel should exist')

    await db.insert(tables.notificationDestinations).values({
      notificationId,
      providerId: provider.id,
      telegramChannelId: channel.id,
      config: { type: 'telegram' },
      message: 'Existing live announcement',
      isActive: true
    })

    activeDelivery = await readActiveDelivery()

    const [active] = activeDelivery

    assert.equal(activeDelivery.length, 1)
    assert.ok(active?.isActive, 'The fixture destination should be active')
    assert.ok(active.notification?.isActive, 'The fixture announcement should be active')
    assert.equal(active.provider?.type, 'telegram')
    assert.ok(active.telegramChannel?.isVerified, 'The fixture Telegram channel should be verified')

    const app = createApp()

    app.use(toTestHandler(apiSessionCheck))
    app.use(toTestHandler(databaseMiddleware))

    const routes = createRouter()
    const route = '/api/notifications/drafts/:draftId/telegram'

    routes.get(route, toTestHandler(readDraftHandler))
    routes.put(route, toTestHandler(startDraftHandler))
    routes.post(`${route}/cancel`, toTestHandler(cancelDraftHandler))
    routes.post(`${route}/restart`, toTestHandler(restartDraftHandler))

    routes.post('/test-session/:userId', toTestHandler(defineEventHandler(async (event) => {
      const userId = getRouterParam(event, 'userId')

      assert.ok(userId && userIds.includes(userId), 'Only fixture users may sign in')
      await updateAppSession(event, { userId })

      event.res.status = 204

      return null
    })))

    app.use(routes)

    server = createServer(toNodeListener(app))

    server.listen(0, '127.0.0.1')
    await once(server, 'listening')

    const address = server.address()

    assert.ok(address && typeof address !== 'string', 'The HTTP test server should bind to a port')

    const origin = `http://127.0.0.1:${address.port}`

    baseUrl = new URL(origin)

    const sessions = await Promise.all([
      login(ownerId), login(ownerId), login(otherId)
    ])

    ownerCookie = sessions[0]
    secondOwnerCookie = sessions[1]
    otherCookie = sessions[2]
  })

  afterAll(async () => {
    try {
      if (server !== undefined) {
        const closeServer = server.close.bind(server)
        const close = promisify(closeServer)

        await close()
      }

      await cleanup?.()
    } finally {
      neonConfig.fetchEndpoint = originalNeonEndpoint

      vi.unstubAllEnvs()
    }
  })

  it('only lets the owner read or mutate a draft and start one for their notification', async () => {
    const draftId = randomUUID()

    const input = {
      notificationId,
      message
    }

    const ownerInput = requestWithBody(ownerCookie, input)
    const response = await requestDraft(draftId, '', ownerInput)
    const draft = await readSuccess(response)
    const attempt = { attemptId: draft.attemptId }

    const foreignInput = {
      notificationId: otherNotificationId,
      message
    }

    const otherOwnerInput = requestWithBody(otherCookie, foreignInput)
    const otherCommand = requestWithBody(otherCookie, attempt, 'POST')
    const unownedInput = requestWithBody(otherCookie, input)
    const missingDraftId = randomUUID()

    const responses = await Promise.all([
      requestDraft(draftId, ''),
      requestDraft(draftId, '', { headers: { cookie: otherCookie } }),
      requestDraft(draftId, '', otherOwnerInput),
      requestDraft(draftId, '/cancel', otherCommand),
      requestDraft(draftId, '/restart', otherCommand),
      requestDraft(missingDraftId, '', unownedInput),
      requestDraft(missingDraftId, '', { headers: { cookie: ownerCookie } })
    ])

    const statuses = responses.map(({ status }) => status)

    expect(statuses).toStrictEqual([401, 404, 404, 404, 404, 404, 404])

    const unchangedResponse = await requestDraft(draftId, '', { headers: { cookie: ownerCookie } })
    const unchanged = await readSuccess(unchangedResponse)

    expect(unchanged).toStrictEqual(draft)
  })

  it('recovers two distinct drafts across sessions and binds a token to the first Telegram sender', async () => {
    const draftId = randomUUID()
    const otherDraftId = randomUUID()
    const otherMessage = '🎉'.repeat(250)
    const overLimit = `${otherMessage}A`

    const payload = {
      notificationId,
      message
    }

    const input = requestWithBody(ownerCookie, payload)
    const duplicateInput = requestWithBody(secondOwnerCookie, payload)

    const otherInput = requestWithBody(ownerCookie, {
      notificationId,
      message: otherMessage
    })

    const invalidInput = requestWithBody(ownerCookie, {
      notificationId,
      message: overLimit
    })

    const outOfRangeInput = requestWithBody(ownerCookie, {
      notificationId: 2_147_483_648,
      message
    })

    const [invalid, outOfRange] = await Promise.all([
      requestDraft(otherDraftId, '', invalidInput),
      requestDraft(otherDraftId, '', outOfRangeInput)
    ])

    expect(invalid.status).toBe(400)
    expect(outOfRange.status).toBe(400)

    const before = await readDatabaseTime()

    const [firstResponse, secondResponse, duplicateResponse] = await Promise.all([
      requestDraft(draftId, '', input),
      requestDraft(otherDraftId, '', otherInput),
      requestDraft(draftId, '', duplicateInput)
    ])

    const after = await readDatabaseTime()
    const first = await readSuccess(firstResponse)
    const second = await readSuccess(secondResponse)
    const { url, token } = parseStartLink(first.startUrl)
    const { token: secondToken } = parseStartLink(second.startUrl)

    expect(ownerCookie).not.toBe(secondOwnerCookie)

    expect(first).toStrictEqual({
      draftId,
      notificationId,
      message,
      twitchChannel,
      attemptId: first.attemptId,
      expiresAt: first.expiresAt,
      status: 'waiting',
      candidate: null,
      startUrl: first.startUrl
    })

    expectFiveMinuteDeadline(first.expiresAt, before, after)

    expect(url.origin).toBe('https://t.me')
    expect(url.pathname).toBe('/pepega_app_test_bot')
    expect(token).toMatch(/^[\w-]{43}$/u)
    expect(second.draftId).toBe(otherDraftId)
    expect(second.message).toBe(otherMessage)
    expect(second.attemptId).not.toBe(first.attemptId)
    expect(secondToken).not.toBe(token)

    const duplicate = await readSuccess(duplicateResponse)

    expect(duplicate).toStrictEqual(first)

    await expectActiveDeliveryUnchanged()

    const recoveryResponse = await requestDraft(draftId, '', { headers: { cookie: secondOwnerCookie } })
    const recovered = await readSuccess(recoveryResponse)

    expect(recovered).toStrictEqual(first)

    const conflicting = await requestDraft(draftId, '', otherInput)

    expect(conflicting.status).toBe(409)

    const wrongBot = await claimTelegramAttempt(db, {
      token,
      senderId: '12345',
      botName: '@other_bot'
    })

    expect(wrongBot).toBeNull()

    const senderIds = ['12345', '54321']

    const pendingClaims = senderIds.map((senderId) => claimTelegramAttempt(db, {
      token,
      senderId,
      botName
    }))

    const claims = await Promise.all(pendingClaims)

    const expectedClaim = {
      draftId,
      attemptId: first.attemptId,
      twitchChannel
    }

    const successfulClaims = claims.filter((claim) => claim !== null)

    expect(successfulClaims).toStrictEqual([expectedClaim])

    const winningIndex = claims.findIndex((claim) => claim !== null)
    const winningSender = senderIds[winningIndex]

    assert.ok(winningSender, 'One sender should claim the attempt')

    const retry = await claimTelegramAttempt(db, {
      token,
      senderId: winningSender,
      botName
    })

    expect(retry).toStrictEqual(expectedClaim)

    const recovery = { headers: { cookie: secondOwnerCookie } }

    const [choosingResponse, unaffectedResponse] = await Promise.all([
      requestDraft(draftId, '', recovery),
      requestDraft(otherDraftId, '', recovery)
    ])

    const choosing = await readSuccess(choosingResponse)
    const unaffected = await readSuccess(unaffectedResponse)

    expect(choosing).toMatchObject({
      status: 'choosing',
      attemptId: first.attemptId
    })

    expect(unaffected).toStrictEqual(second)

    await expectActiveDeliveryUnchanged()
  })

  it('cancels a claimed attempt with uppercase UUIDs and rejects stale commands after restart', async () => {
    const draftId = randomUUID()

    const input = requestWithBody(ownerCookie, {
      notificationId,
      message
    })

    const initialResponse = await requestDraft(draftId, '', input)
    const initial = await readSuccess(initialResponse)
    const { token } = parseStartLink(initial.startUrl)
    const senderId = '12345'

    const claimInput = {
      token,
      senderId,
      botName
    }

    const claim = await claimTelegramAttempt(db, claimInput)

    expect(claim).toStrictEqual({
      draftId,
      attemptId: initial.attemptId,
      twitchChannel
    })

    const uppercaseDraftId = draftId.toUpperCase()
    const uppercaseAttemptId = initial.attemptId.toUpperCase()
    const attempt = { attemptId: uppercaseAttemptId }
    const command = requestWithBody(secondOwnerCookie, attempt, 'POST')
    const cancelResponse = await requestDraft(uppercaseDraftId, '/cancel', command)
    const cancelled = await readSuccess(cancelResponse)
    const cancelledSender = await readDraftSender(draftId)

    expect(cancelled).toMatchObject({
      status: 'cancelled',
      attemptId: initial.attemptId,
      startUrl: null
    })

    expect(cancelledSender).toBeNull()

    await expectActiveDeliveryUnchanged()

    const [repeatedResponse, oldClaim] = await Promise.all([
      requestDraft(draftId, '/cancel', command),
      claimTelegramAttempt(db, claimInput)
    ])

    const repeated = await readSuccess(repeatedResponse)

    expect(repeated).toStrictEqual(cancelled)
    expect(oldClaim).toBeNull()

    const restartResponse = await requestDraft(draftId, '/restart', command)
    const restarted = await readSuccess(restartResponse)

    expect(restarted).toMatchObject({
      draftId,
      notificationId,
      message,
      status: 'waiting'
    })

    expect(restarted.attemptId).not.toBe(initial.attemptId)
    expect(restarted.startUrl).not.toBe(initial.startUrl)

    const [staleCancel, staleRestart] = await Promise.all([
      requestDraft(draftId, '/cancel', command),
      requestDraft(draftId, '/restart', command)
    ])

    expect(staleCancel.status).toBe(409)
    expect(staleRestart.status).toBe(409)

    const recoveryResponse = await requestDraft(draftId, '', { headers: { cookie: ownerCookie } })
    const recovered = await readSuccess(recoveryResponse)

    expect(recovered).toStrictEqual(restarted)

    await expectActiveDeliveryUnchanged()
  })

  it('restarts directly from choosing and lets a new sender claim the replacement link', async () => {
    const draftId = randomUUID()

    const input = requestWithBody(ownerCookie, {
      notificationId,
      message
    })

    const initialResponse = await requestDraft(draftId, '', input)
    const initial = await readSuccess(initialResponse)
    const { token } = parseStartLink(initial.startUrl)

    const claimInput = {
      token,
      senderId: '12345',
      botName
    }

    const claim = await claimTelegramAttempt(db, claimInput)

    expect(claim).toStrictEqual({
      draftId,
      attemptId: initial.attemptId,
      twitchChannel
    })

    const command = requestWithBody(secondOwnerCookie, { attemptId: initial.attemptId }, 'POST')
    const before = await readDatabaseTime()
    const restartResponse = await requestDraft(draftId, '/restart', command)
    const after = await readDatabaseTime()
    const restarted = await readSuccess(restartResponse)
    const { token: newToken } = parseStartLink(restarted.startUrl)
    const storedSender = await readDraftSender(draftId)

    expect(restarted).toMatchObject({
      draftId,
      notificationId,
      message,
      status: 'waiting'
    })

    expect(restarted.attemptId).not.toBe(initial.attemptId)
    expect(newToken).not.toBe(token)

    expectFiveMinuteDeadline(restarted.expiresAt, before, after)

    expect(storedSender).toBeNull()

    await expectActiveDeliveryUnchanged()

    const staleClaim = await claimTelegramAttempt(db, claimInput)

    const newClaim = await claimTelegramAttempt(db, {
      token: newToken,
      senderId: '54321',
      botName
    })

    expect(staleClaim).toBeNull()

    expect(newClaim).toStrictEqual({
      draftId,
      attemptId: restarted.attemptId,
      twitchChannel
    })
  })

  it('expires by the database clock, clears only expired senders and preserves the message on restart', async () => {
    const draftId = randomUUID()
    const freshDraftId = randomUUID()

    const input = requestWithBody(ownerCookie, {
      notificationId,
      message: ''
    })

    const [initialResponse, freshResponse] = await Promise.all([
      requestDraft(draftId, '', input),
      requestDraft(freshDraftId, '', input)
    ])

    const initial = await readSuccess(initialResponse)
    const fresh = await readSuccess(freshResponse)
    const { token } = parseStartLink(initial.startUrl)
    const { token: freshToken } = parseStartLink(fresh.startUrl)
    const senderId = '12345'
    const freshSenderId = '54321'

    const claimInput = {
      token,
      senderId,
      botName
    }

    const [claim, freshClaim] = await Promise.all([
      claimTelegramAttempt(db, claimInput),
      claimTelegramAttempt(db, {
        token: freshToken,
        senderId: freshSenderId,
        botName
      })
    ])

    expect(initial.message).toBe('')

    expect(claim).toStrictEqual({
      draftId,
      attemptId: initial.attemptId,
      twitchChannel
    })

    expect(freshClaim).toStrictEqual({
      draftId: freshDraftId,
      attemptId: fresh.attemptId,
      twitchChannel
    })

    await db
      .update(tables.telegramConnectionDrafts)
      .set({ expiresAt: sql`clock_timestamp() - interval '1 minute'` })
      .where(
        eq(tables.telegramConnectionDrafts.id, draftId)
      )

    const currentDatabaseTime = await readDatabaseTime()
    const earlierApplicationTime = currentDatabaseTime - 120_000
    const applicationClock = vi.spyOn(Date, 'now').mockReturnValue(earlierApplicationTime)

    try {
      const [expiredResponse, expiredClaim] = await Promise.all([
        requestDraft(draftId, '', { headers: { cookie: secondOwnerCookie } }),
        claimTelegramAttempt(db, claimInput)
      ])

      const expired = await readSuccess(expiredResponse)

      expect(expired).toMatchObject({
        status: 'expired',
        attemptId: initial.attemptId,
        startUrl: null
      })

      expect(expiredClaim).toBeNull()
    } finally {
      applicationClock.mockRestore()
    }

    await expectActiveDeliveryUnchanged()
    await clearExpiredTelegramSenders(db)

    const [expiredSender, freshSender] = await Promise.all([
      readDraftSender(draftId),
      readDraftSender(freshDraftId)
    ])

    expect(expiredSender).toBeNull()
    expect(freshSender).toBe(freshSenderId)

    const command = requestWithBody(ownerCookie, { attemptId: initial.attemptId }, 'POST')
    const response = await requestDraft(draftId, '/restart', command)
    const restarted = await readSuccess(response)
    const { token: newToken } = parseStartLink(restarted.startUrl)

    const replacementClaim = await claimTelegramAttempt(db, {
      token: newToken,
      senderId,
      botName
    })

    expect(restarted.status).toBe('waiting')
    expect(restarted.message).toBe('')
    expect(restarted.attemptId).not.toBe(initial.attemptId)
    expect(newToken).not.toBe(token)

    expect(replacementClaim).toStrictEqual({
      draftId,
      attemptId: restarted.attemptId,
      twitchChannel
    })

    await expectActiveDeliveryUnchanged()
  })

  it('restores text containing a NUL and an unpaired UTF-16 surrogate exactly', async () => {
    const draftId = randomUUID()
    const originalText = 'Stream announcement\u0000 with an unpaired surrogate \uD800'

    const input = requestWithBody(ownerCookie, {
      notificationId,
      message: originalText
    })

    const initialResponse = await requestDraft(draftId, '', input)
    const initial = await readSuccess(initialResponse)
    const recoveryResponse = await requestDraft(draftId, '', { headers: { cookie: secondOwnerCookie } })
    const recovered = await readSuccess(recoveryResponse)

    expect(initial.message).toBe(originalText)
    expect(recovered).toStrictEqual(initial)
  })

  it('recovers the text after a key change and starts a fresh attempt', async () => {
    const draftId = randomUUID()

    const input = requestWithBody(ownerCookie, {
      notificationId,
      message
    })

    const initialResponse = await requestDraft(draftId, '', input)
    const initial = await readSuccess(initialResponse)
    const { token } = parseStartLink(initial.startUrl)

    vi.stubEnv('ENCRYPTION_KEY', 'telegram-draft-integration-replacement-key')

    try {
      const readResponse = await requestDraft(draftId, '', { headers: { cookie: secondOwnerCookie } })
      const failed = await readSuccess(readResponse)

      expect(failed).toStrictEqual({
        draftId,
        notificationId,
        message,
        twitchChannel,
        attemptId: initial.attemptId,
        expiresAt: initial.expiresAt,
        status: 'failed',
        candidate: null,
        startUrl: null
      })

      const command = requestWithBody(secondOwnerCookie, { attemptId: failed.attemptId }, 'POST')
      const restartResponse = await requestDraft(draftId, '/restart', command)
      const restarted = await readSuccess(restartResponse)
      const { token: newToken } = parseStartLink(restarted.startUrl)

      expect(restarted).toMatchObject({
        draftId,
        notificationId,
        message,
        status: 'waiting'
      })

      expect(restarted.attemptId).not.toBe(failed.attemptId)
      expect(newToken).not.toBe(token)

      const recoveryResponse = await requestDraft(draftId, '', { headers: { cookie: ownerCookie } })
      const recovered = await readSuccess(recoveryResponse)

      expect(recovered).toStrictEqual(restarted)
    } finally {
      vi.stubEnv('ENCRYPTION_KEY', encryptionKey)
    }
  })
})
