import type { TelegramAttemptStatus, TelegramDraftCandidate } from '@pepega/database/types'

interface TwitchChannel {
  broadcasterId: string;
  login: string | null;
  displayName: string | null;
}

export interface TelegramDraft {
  draftId: string;
  notificationId: number;
  message: string;
  twitchChannel: TwitchChannel;
  attemptId: string;
  expiresAt: string;
  status: TelegramAttemptStatus;
  candidate: TelegramDraftCandidate | null;
  startUrl: string | null;
}
