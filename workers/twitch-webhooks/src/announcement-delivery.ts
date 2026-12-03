import { createDrizzle } from '@pepega/database/connection'

import {
  type AnnouncementOutcome,
  claimDueAnnouncements,
  finishAnnouncement,
  recoverInterruptedAnnouncements
} from '@pepega/database/announcement-deliveries'

import { callTelegram } from '@pepega/telegram'
import * as v from 'valibot'
import logger from './logger'

const sentMessage = v.object({ message_id: v.pipe(v.number(), v.safeInteger(), v.minValue(1)) })

interface DeliveryMessage {
  chatId: number;
  message: string;
  attempts: number;
}

async function publish(botToken: string, { chatId, message, attempts }: DeliveryMessage): Promise<AnnouncementOutcome> {
  const response = await callTelegram(botToken, 'sendMessage', {
    chat_id: chatId,
    text: message
  })

  switch (response.kind) {
    case 'success':
      {
      const parsed = v.safeParse(sentMessage, response.result)

      return parsed.success ? {
        status: 'sent',
        messageId: parsed.output.message_id
      } : { status: 'unknown' }
    }

    case 'rejected':
      {
      if (response.retryable && attempts < 5) {
        const backoff = 30 * 2 ** (attempts - 1)

        return {
          status: 'pending',
          retryAfter: response.retryAfter ?? backoff
        }
      }

      return {
        status: 'failed',

        lostAccess: response.code === 403 ||
          (response.code === 400 && Boolean(response.description?.includes('chat not found')))
      }
    }

    case 'unknown': {
      return { status: 'unknown' }
    }
  }
}

export async function processAnnouncementDeliveries(env: Env, streamerId?: number) {
  const { DATABASE_URL: databaseUrl, TELEGRAM_BOT_TOKEN: botToken } = env

  if (!databaseUrl || !botToken) {
    logger.error('Announcement delivery configuration is missing')

    return
  }

  const db = createDrizzle(databaseUrl, env.LOCAL_DATABASE === '1')

  if (streamerId === undefined) {
    await recoverInterruptedAnnouncements(db)
  }

  const jobs = await claimDueAnnouncements(db, streamerId)

  const results = await Promise.allSettled(jobs.map(async (job) => {
    if (job.status !== 'sending' || job.chatId === null || job.message === null) {
      return
    }

    const outcome = await publish(botToken, {
      chatId: job.chatId,
      message: job.message,
      attempts: job.attempts
    })

    await finishAnnouncement(db, job, outcome)
  }))

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('Could not complete the announcement delivery', result.reason)
    }
  }
}
