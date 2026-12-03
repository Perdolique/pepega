export type NotificationProviderType = 'telegram'

/**
 * Notification configuration types 🔥
 * Polymorphic types for different providers
 */
export interface TelegramDestinationConfig {
  type: 'telegram';
}

export type NotificationDestinationConfig = TelegramDestinationConfig

export type TelegramAttemptStatus =
  | 'waiting'
  | 'choosing'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'cancelled'
  | 'expired'
  | 'failed'

export interface TelegramDraftCandidate {
  id: string;
  chatId: number;
  title: string;
  username: string | null;
}

export type AnnouncementDeliveryStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'unknown' | 'skipped'
