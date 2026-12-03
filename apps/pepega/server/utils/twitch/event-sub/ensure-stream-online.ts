import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { encrypt } from '@pepega/utils/crypto'
import { createError } from 'nuxt/server'
import { tables, type createDatabase } from '~~/server/utils/database'
import logger from '~~/server/utils/logger'

import {
  getValidatedEncryptionKey,
  getValidatedTwitchClientId,
  getValidatedWebhookBaseUrl
} from '~~/server/utils/validation'

import { getStoredToken, obtainTwitchAppToken } from '~~/server/utils/twitch/auth'
import { subscribeWebhook } from './stream-online'
import type { WebhookStatus } from '#shared/models/webhooks'

const { streamers, webhooks } = tables

type Database = ReturnType<typeof createDatabase>

const registrationTimeout = 5 * 60 * 1_000

export function streamSubscriptionStatus(status: string | null, startedAt: Date | null): WebhookStatus {
  if (status === null) {
    return 'not_active'
  }

  switch (status) {
    case 'active':
    case 'failed':
    case 'revoked': {
      return status
    }

    case 'pending': {
      const stalled = !startedAt || Date.now() - startedAt.getTime() >= registrationTimeout

      return stalled ? 'failed' : 'pending'
    }

    default: {
      return 'not_active'
    }
  }
}

async function provisionStreamWebhook(db: Database, userId: string) {
  const owned = db.select({
    streamerId: streamers.id,
    type: sql`'stream.online'`.as('type')
  })
    .from(streamers)
    .where(eq(streamers.userId, userId))

  await db.insert(webhooks).select(owned).onConflictDoNothing({ target: [webhooks.streamerId, webhooks.type] })
}

export async function ensureStreamOnlineSubscription(db: Database, userId: string) {
  await provisionStreamWebhook(db, userId)

  const [webhook] = await db.select({
    id: webhooks.id,
    broadcasterId: streamers.broadcasterId,
    status: webhooks.status,
    registrationStartedAt: webhooks.registrationStartedAt
  })
    .from(webhooks)
    .innerJoin(streamers, eq(streamers.id, webhooks.streamerId))
    .where(and(
      eq(streamers.userId, userId),
      eq(webhooks.type, 'stream.online')
    ))

  if (!webhook) {
    throw createError({
      status: 404,
      statusText: 'Twitch channel not found'
    })
  }

  const status = streamSubscriptionStatus(webhook.status, webhook.registrationStartedAt)

  if (status === 'active' || status === 'pending') {
    return {
      webhookId: webhook.id,
      status
    }
  }

  const encryptionKey = getValidatedEncryptionKey()
  const secret = crypto.randomUUID()
  const secretHash = await encrypt(secret, encryptionKey)

  const pendingExpired = and(
    eq(webhooks.status, 'pending'),
    or(isNull(webhooks.registrationStartedAt), lt(webhooks.registrationStartedAt, sql`now() - interval '5 minutes'`))
  )

  const [claimed] = await db.update(webhooks)
    .set({
      status: 'pending',
      secretHash,
      subscriptionId: null,
      registrationStartedAt: sql`clock_timestamp()`
    })
    .where(and(
      eq(webhooks.id, webhook.id),
      or(inArray(webhooks.status, ['not_active', 'failed', 'revoked']), pendingExpired)
    ))
    .returning({ id: webhooks.id })

  if (!claimed) {
    return {
      webhookId: webhook.id,
      status: 'pending' as const
    }
  }

  const current = and(eq(webhooks.id, webhook.id), eq(webhooks.secretHash, secretHash))
  const pending = and(current, eq(webhooks.status, 'pending'))

  try {
    const clientId = getValidatedTwitchClientId()
    const baseUrl = getValidatedWebhookBaseUrl()
    const callbackUrl = new URL('/online', baseUrl).href
    const appAccessToken = await getStoredToken(encryptionKey) ?? await obtainTwitchAppToken(encryptionKey)

    const result = await subscribeWebhook({
      appAccessToken,
      clientId,
      broadcasterUserId: webhook.broadcasterId,
      callbackUrl,
      secret
    })

    const subscriptionId = result.data?.data[0]?.id

    if (!subscriptionId) {
      throw new Error('Twitch did not return a subscription ID', { cause: result.error })
    }

    await db.update(webhooks).set({ subscriptionId }).where(pending)

    return {
      webhookId: webhook.id,
      status: 'pending' as const
    }
  } catch (error) {
    logger.error('Failed to register the Twitch stream subscription', error)

    const [failed] = await db.update(webhooks).set({ status: 'failed' }).where(pending).returning({ id: webhooks.id })
    const resultStatus = failed ? 'failed' : 'active'

    return {
      webhookId: webhook.id,
      status: resultStatus
    } as const
  }
}
