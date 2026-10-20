import { ModelWeights, FeedbackLogEntry, PushNotificationSettings } from '../types/tennis.js';

export const FIRESTORE_DATABASE_ID = 'ai-studio-remixtenisenvivo-63cd4b92-e16f-4cab-a5ff-dd22f0f58b85';

export interface UserSyncProfile {
  syncKey: string;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  bankroll?: number;
  riskSettings?: any;
  semaphoreThresholds?: any;
  lastSyncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export function normalizeSyncKey(key: string): string {
  return String(key || '').trim().toLowerCase();
}

export function syncKeyToDocId(key: string): string {
  const normalized = normalizeSyncKey(key);
  return normalized.replace(/[^a-zA-Z0-9_-]/g, '_');
}
