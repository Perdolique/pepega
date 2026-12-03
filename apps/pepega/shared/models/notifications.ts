import type { StrictExtract } from 'ts-essentials'
import type { TelegramDestinationConfig } from '@pepega/database/types'
import type { EventSubscriptionType } from '@pepega/twitch/models/event-sub'

export type NotificationEventType = StrictExtract<EventSubscriptionType, 'stream.online'>

export interface NotificationModel {
  id: number;
  isActive: boolean;
}

interface LegacyTelegramConnection {
  type: 'legacy';
  username: string;
}

interface ConfirmedTelegramConnection {
  type: 'confirmed';
  title: string;
  username: string | null;
}

export interface NotificationDestinationModel {
  id: number;
  config: TelegramDestinationConfig;
  isActive: boolean;
  message: string;
  connection: LegacyTelegramConnection | ConfirmedTelegramConnection | null;
}
