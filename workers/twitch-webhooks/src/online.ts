import { assertMethod, defineHandler, HTTPError, noContent, type H3Event } from 'h3'
import * as v from 'valibot'
import { and, eq, isNull, or } from 'drizzle-orm'
import { safeDestr } from 'destr'
import { verifyEventMessage } from '@pepega/twitch/auth'
import { createDrizzle, tables } from '@pepega/database/connection'
import { recordStreamAnnouncement } from '@pepega/database/announcement-deliveries'
import { decrypt } from '@pepega/utils/crypto'
import { getValidatedRequiredEnv, validateEventMessageType, validateEventVerificationHeaders } from './utils/validation'
import { streamOnlineNotificationSchema } from './utils/validation/event-sub/notification'
import { processAnnouncementDeliveries } from './announcement-delivery'

const { webhooks, streamers } = tables

// Include a leading BOM in the signed text.
const bodyDecoder = new TextDecoder('utf-8', {
  fatal: false,
  ignoreBOM: true
})

const subscription = v.object({
  id: v.string(),
  type: v.literal('stream.online'),
  condition: v.object({ broadcaster_user_id: v.string() })
})

const twitchEnvelope = v.object({
  subscription,
  challenge: v.optional(v.string())
})

function parseSignedBody(event: H3Event, rawBody: string) {
  try {
    const headers = Object.fromEntries(event.req.headers)
    const signature = validateEventVerificationHeaders(headers)
    const body: unknown = safeDestr(rawBody)
    const envelope = v.parse(twitchEnvelope, body)

    return {
      body,
      envelope,
      signature
    }
  } catch {
    throw new HTTPError({
      status: 400,
      statusText: 'Invalid Twitch event'
    })
  }
}

export default defineHandler(async (event) => {
  assertMethod(event, ['POST', 'PATCH', 'PUT', 'DELETE'])

  const messageType = validateEventMessageType(event.req.headers.get('twitch-eventsub-message-type'))
  const rawBody = bodyDecoder.decode(await event.req.arrayBuffer())
  const { body, envelope, signature } = parseSignedBody(event, rawBody)
  const { id: subscriptionId, condition } = envelope.subscription
  const isChallenge = messageType === 'webhook_callback_verification'
  const { databaseUrl, localDatabase, encryptionKey } = getValidatedRequiredEnv(event)
  const db = createDrizzle(databaseUrl, localDatabase)
  const exactSubscription = eq(webhooks.subscriptionId, subscriptionId)
  const pending = and(eq(webhooks.status, 'pending'), isNull(webhooks.subscriptionId))

  const [webhook] = await db.select({
    id: webhooks.id,
    streamerId: webhooks.streamerId,
    secretHash: webhooks.secretHash,
    status: webhooks.status
  })
    .from(webhooks)
    .innerJoin(streamers, eq(streamers.id, webhooks.streamerId))
    .where(and(
      eq(streamers.broadcasterId, condition.broadcaster_user_id),
      eq(webhooks.type, 'stream.online'),
      isChallenge ? or(exactSubscription, pending) : exactSubscription
    ))

  if (!webhook?.secretHash) {
    throw new HTTPError({
      status: 404,
      statusText: 'Twitch subscription not found'
    })
  }

  const secret = await decrypt(webhook.secretHash, encryptionKey)

  const valid = await verifyEventMessage({
    ...signature,
    bodyString: rawBody,
    secret
  })

  if (!valid) {
    throw new HTTPError({
      status: 403,
      statusText: 'Invalid Twitch event signature'
    })
  }

  const currentWebhook = and(eq(webhooks.id, webhook.id), eq(webhooks.secretHash, webhook.secretHash))

  if (isChallenge) {
    if (envelope.challenge === undefined || (webhook.status !== 'pending' && webhook.status !== 'active')) {
      throw new HTTPError({
        status: 409,
        statusText: 'Twitch subscription is not awaiting verification'
      })
    }

    // Twitch may issue the challenge before the create request returns its subscription ID.
    const [updated] = await db.update(webhooks)
      .set({
        status: 'active',
        subscriptionId
      })
      .where(and(currentWebhook, or(exactSubscription, pending)))
      .returning({ id: webhooks.id })

    if (!updated) {
      throw new HTTPError({
        status: 409,
        statusText: 'Twitch subscription changed during verification'
      })
    }

    event.res.headers.set('content-type', 'text/plain')

    return envelope.challenge
  }

  if (messageType === 'revocation') {
    await db.update(webhooks)
      .set({ status: 'revoked' })
      .where(and(currentWebhook, exactSubscription))

    return noContent()
  }

  const notification = v.safeParse(streamOnlineNotificationSchema, body)

  if (!notification.success || notification.output.event.broadcaster_user_id !== condition.broadcaster_user_id) {
    throw new HTTPError({
      status: 400,
      statusText: 'Invalid stream notification'
    })
  }

  if (webhook.status !== 'active') {
    return noContent()
  }

  await recordStreamAnnouncement(db, webhook.streamerId, notification.output.event.id)

  const { ctx, env } = event.context.cloudflare

  ctx.waitUntil(processAnnouncementDeliveries(env, webhook.streamerId))

  return noContent()
})
