import { limits } from './constants'
import { sql } from 'drizzle-orm'

import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar
} from 'drizzle-orm/pg-core'

import type {
  AnnouncementDeliveryStatus,
  NotificationDestinationConfig,
  NotificationProviderType,
  TelegramAttemptStatus,
  TelegramDraftCandidate
} from './types'

/**
 * Users table
 */

export const users = pgTable('users', {
  id:
    uuid()
    .default(sql`uuid_generate_v7()`)
    .primaryKey(),

  isAdmin:
    boolean()
    .notNull()
    .default(false),

  isStreamer:
    boolean()
    .notNull()
    .default(false),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
})

/**
 * OAuth providers table
 *
 * This table is used to store OAuth providers
 * For example, Twitch, Google, Facebook, etc.
 */

export const oauthProviders = pgTable('oauthProviders', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  type:
    varchar({
      length: limits.maxOAuthProviderTypeLength
    })
    .notNull()
    .unique(),

  name:
    varchar({
      length: limits.maxOAuthProviderNameLength
    })
    .notNull(),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
})

/**
 * OAuth accounts table
 *
 * This table is used to store OAuth accounts linked to the user
 * For example, if the user logs in with Twitch, we store the Twitch account ID here
 */

export const oauthAccounts = pgTable('oauthAccounts', {
  id:
    uuid()
    .default(sql`uuid_generate_v7()`)
    .primaryKey(),

  userId:
    uuid()
    .notNull()
    .references(() => users.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  providerId:
    integer()
    .notNull()
    .references(() => oauthProviders.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  accountId:
    varchar()
    .notNull(),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
}, (table) => [
  unique().on(table.providerId, table.accountId)
])

/**
 * Streamers table
 *
 * This table is used to store streamers
 */
export const streamers = pgTable('streamers', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  broadcasterId:
    varchar()
    .notNull(),

  login: varchar(),
  displayName: varchar(),

  userId:
    uuid()
    .references(() => users.id, {
      onDelete: 'set null',
      onUpdate: 'cascade'
    }),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
}, (table) => [
  unique().on(table.userId, table.broadcasterId),
  index().on(table.broadcasterId)
])

/**
 * Webhooks
 *
 * This table is used to store webhooks
 */
export const webhooks = pgTable('webhooks', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  streamerId:
    integer()
    .notNull()
    .references(() => streamers.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  // Example: https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types/#streamonline
  type:
    varchar()
    .notNull(),

  // not_active, active, pending, failed, revoked
  status:
    varchar()
    .notNull()
    .default('not_active'),

  // Hashed secret used to sign the webhook on the Twitch side
  secretHash: varchar(),

  // The subscription ID from Twitch registration
  // TODO: createdAt should be used to get only the latest subscription
  subscriptionId: varchar(),
  registrationStartedAt: timestamp({ withTimezone: true }),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
}, (table) => [
  unique().on(table.streamerId, table.type),
  index().on(table.subscriptionId, table.type)
])

/**
 * Notification providers
 *
 * This table is used to store preconfigured providers (Telegram, Discord, etc.)
 */
export const notificationProviders = pgTable('notificationProviders', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  // 'telegram', 'discord', etc.
  type:
    varchar()
    .notNull()
    .unique()
    .$type<NotificationProviderType>(),

  // Human readable name of the provider: 'Telegram', 'Discord', etc.
  name:
    varchar()
    .notNull(),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
})

/**
 * Notifications
 *
 * This table is used to store notifications for specific streamers and notification types
 * Example: 'stream.online' for Perdolique
 */
export const notifications = pgTable('notifications', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  streamerId:
    integer()
    .notNull()
    .references(() => streamers.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  // TODO: add $type<EventSubscriptionType>() if it makes sense
  eventType:
    varchar()
    .notNull(),

  isActive:
    boolean()
    .notNull()
    .default(true),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
}, (table) => [
  unique().on(table.streamerId, table.eventType)
])

// A draft keeps its identity and message when its current attempt is replaced.
export const telegramConnectionDrafts = pgTable('telegramConnectionDrafts', {
  id: uuid().primaryKey(),

  userId:
    uuid()
    .notNull()
    .references(() => users.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  notificationId:
    integer()
    .notNull()
    .references(() => notifications.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  // JSON string encoding keeps all accepted UTF-16 code units intact.
  message: text().notNull(),

  attemptId:
    uuid()
    .notNull()
    .unique(),

  botName: varchar().notNull(),

  tokenHash:
    varchar()
    .notNull()
    .unique(),

  encryptedToken: varchar().notNull(),

  expiresAt:
    timestamp({ withTimezone: true })
    .notNull(),

  status:
    varchar()
    .$type<TelegramAttemptStatus>()
    .notNull()
    .default('waiting'),

  senderId: varchar(),
  pickerMessageId: integer(),
  lastSentUpdateId: bigint({ mode: 'number' }),
  candidate: jsonb().$type<TelegramDraftCandidate>()
}, (table) => [
  index().on(table.notificationId),
  index().on(table.userId),
  unique('telegram_draft_bot_sender_picker_unique').on(table.botName, table.senderId, table.pickerMessageId),
  index().on(table.expiresAt).where(sql`${table.senderId} is not null`)
])

/**
 * Notification destinations
 *
 * Specific settings for each notification and destination
 */
export const notificationDestinations = pgTable('notificationDestinations', {
  id:
    integer()
    .primaryKey()
    .generatedAlwaysAsIdentity({
      startWith: 1
    }),

  notificationId:
    integer()
    .notNull()
    .references(() => notifications.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  providerId:
    integer()
    .notNull()
    .references(() => notificationProviders.id, {
      onDelete: 'cascade',
      onUpdate: 'cascade'
    }),

  message:
    varchar()
    .notNull(),

  // Polymorphic provider configuration 🚀
  config:
    jsonb()
    .$type<NotificationDestinationConfig>()
    .notNull(),

  telegramChatId: bigint({ mode: 'number' }),
  telegramChannelTitle: varchar(),
  telegramChannelUsername: varchar(),
  telegramAccessLost: boolean().notNull().default(false),

  isActive:
    boolean()
    .notNull()
    .default(true),

  createdAt:
    timestamp({
      withTimezone: true,
      mode: 'string'
    })
    .notNull()
    .defaultNow()
}, (table) => [
  unique().on(table.notificationId, table.providerId)
])

// A streamer has one Telegram announcement per stream. Keep skipped events to deduplicate replays after reconnecting.
export const announcementDeliveries = pgTable('announcementDeliveries', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  streamerId: integer().notNull().references(() => streamers.id, { onDelete: 'cascade' }),
  destinationId: integer().references(() => notificationDestinations.id, { onDelete: 'set null' }),
  streamId: varchar().notNull(),
  telegramChatId: bigint({ mode: 'number' }),
  message: text(),
  status: varchar().$type<AnnouncementDeliveryStatus>().notNull(),
  attempts: integer().notNull().default(0),
  nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp({ withTimezone: true }),
  telegramMessageId: bigint({ mode: 'number' }),
  confirmedAt: timestamp({ withTimezone: true })
}, (table) => [
  unique().on(table.streamerId, table.streamId),
  index().on(table.streamerId, table.id),
  index().on(table.nextAttemptAt).where(sql`${table.status} = 'pending'`),
  index().on(table.claimedAt).where(sql`${table.status} = 'sending'`)
])

/**
 * Configs
 */
export const config = pgTable('config', {
  key:
    varchar()
    .primaryKey()
    .notNull(),

  value:
    varchar()
    .notNull()
})
