import type { StrictExtract } from 'ts-essentials'
import type { AnnouncementDeliveryStatus, TelegramDestinationConfig } from '@pepega/database/types'
import type { EventSubscriptionType } from '@pepega/twitch/models/event-sub'
import type { WebhookStatus } from './webhooks'

export type NotificationEventType = StrictExtract<EventSubscriptionType, 'stream.online'>

export interface NotificationModel {
  id: number;
  isActive: boolean;
  twitchChannel?: string;
  twitchStatus?: WebhookStatus;
}

interface ConfirmedTelegramConnection {
  type: 'confirmed';
  title: string;
  username: string | null;
  accessLost: boolean;
}

interface AnnouncementDelivery {
  id: number;
  status: AnnouncementDeliveryStatus;
  confirmedAt: string | null;
  canRetry: boolean;
}

export interface NotificationDestinationModel {
  id: number;
  config: TelegramDestinationConfig;
  isActive: boolean;
  message: string;
  connection: ConfirmedTelegramConnection | null;
  lastDelivery?: AnnouncementDelivery;
}

export type NotificationDestinationUpdate = {
  notificationId: number;
  destinationId: number;
} & ({
  isActive: boolean;
} | {
  message: string;
})
