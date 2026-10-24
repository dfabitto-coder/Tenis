import { ModelWeights, FeedbackLogEntry, PushNotificationSettings } from '../types/tennis.js';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import {
  getSavedBankroll,
  saveBankroll,
  loadRiskProfileSettings,
  saveRiskProfileSettings,
  loadSemaphoreThresholds,
  saveSemaphoreThresholds,
} from './oddsService.js';
import {
  saveProfileToUpstash,
  loadProfileFromUpstash,
  isUpstashConfigured,
} from './upstashService.js';

export interface CloudSyncPayload {
  syncKey: string;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  bankroll?: number;
  riskSettings?: any;
  semaphoreThresholds?: any;
  appVersion?: string;
  syncedAt?: string;
}

export interface CloudSyncResponse {
  success: boolean;
  message?: string;
  syncedAt?: string;
  weights?: ModelWeights;
  feedbackLogs?: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  bankroll?: number;
  riskSettings?: any;
  semaphoreThresholds?: any;
  isNewAccount?: boolean;
  storage?: string;
}

const STORAGE_SYNC_KEY = 'acepredict_cloud_sync_key';
const STORAGE_LAST_SYNCED = 'acepredict_cloud_last_synced';
const STORAGE_OFFLINE_BACKUP = 'acepredict_cloud_local_snapshot';

export function getSavedSyncKey(): string {
  if (typeof window === 'undefined') return 'd.fabitto@gmail.com';
  return localStorage.getItem(STORAGE_SYNC_KEY) || 'd.fabitto@gmail.com';
}

export function saveSyncKey(key: string): void {
  const normalized = key.trim().toLowerCase();
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_SYNC_KEY, normalized);
    try {
      window.dispatchEvent(new CustomEvent('upstash-email-updated', { detail: { email: normalized } }));
    } catch {}
  }
}

export function clearSyncKey(): void {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(STORAGE_SYNC_KEY);
  }
}

export function getLastSyncedTime(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(STORAGE_LAST_SYNCED);
}

export function setLastSyncedTime(isoString: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_LAST_SYNCED, isoString);
    try {
      window.dispatchEvent(new CustomEvent('upstash-sync-updated', { detail: { syncedAt: isoString } }));
    } catch {}
  }
}

function extractErrorMessage(err: any): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (typeof err.message === 'string' && err.message !== '[object Object]') return err.message;
  if (typeof err.error === 'string') return err.error;
  if (err.error && typeof err.error.message === 'string') return err.error.message;
  try {
    const serialized = JSON.stringify(err);
    if (serialized && serialized !== '{}') return serialized;
  } catch {}
  return String(err) === '[object Object]' ? 'Error de comunicación con el servidor' : String(err);
}

/**
 * Save calibration weights, learning logs, push settings and match hit/miss statuses to the cloud.
 */
export async function saveToCloud(
  syncKey: string,
  weights: ModelWeights,
  feedbackLogs: FeedbackLogEntry[],
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
  pushSettings?: PushNotificationSettings
): Promise<CloudSyncResponse> {
  const normalizedKey = syncKey.trim().toLowerCase();
  if (!normalizedKey) {
    throw new Error('Debes ingresar tu correo electrónico para sincronizar.');
  }

  const payload: CloudSyncPayload = {
    syncKey: normalizedKey,
    weights,
    feedbackLogs,
    matchFeedbacks: matchFeedbacks || {},
    pushSettings,
    bankroll: getSavedBankroll(),
    riskSettings: loadRiskProfileSettings(),
    semaphoreThresholds: loadSemaphoreThresholds(),
    appVersion: '2.5.0',
    syncedAt: new Date().toISOString(),
  };

  // Always keep offline copies in local storage keyed to this specific email
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_OFFLINE_BACKUP, JSON.stringify(payload));
      localStorage.setItem(`ace_cloud_profile_${normalizedKey}`, JSON.stringify(payload));
    } catch (e) {}
  }

  const base = typeof window !== 'undefined' ? window.location.origin : '';

  try {
    const res = await fetch(`${base}/api/tennis/cloud-sync/save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
      },
      cache: 'no-store',
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      saveSyncKey(normalizedKey);
      setLastSyncedTime(data.syncedAt || payload.syncedAt || new Date().toISOString());
      return {
        success: true,
        message: 'Guardado correctamente en la nube (Upstash Redis).',
        syncedAt: data.syncedAt || payload.syncedAt,
        storage: data.storage || 'upstash',
      };
    } else {
      const err = await res.json().catch(() => ({}));
      const msg = extractErrorMessage(err) || 'Error al guardar en el servidor.';
      throw new Error(msg);
    }
  } catch (e: any) {
    // Intento directo en Upstash Redis
    try {
      const directOk = await saveProfileToUpstash({
        syncKey: normalizedKey,
        weights: payload.weights,
        feedbackLogs: payload.feedbackLogs,
        matchFeedbacks: payload.matchFeedbacks,
        pushSettings: payload.pushSettings,
        bankroll: payload.bankroll,
        riskSettings: payload.riskSettings,
        semaphoreThresholds: payload.semaphoreThresholds,
        lastSyncedAt: payload.syncedAt,
      });
      if (directOk) {
        saveSyncKey(normalizedKey);
        const now = new Date().toISOString();
        setLastSyncedTime(now);
        return {
          success: true,
          syncedAt: now,
          message: 'Guardado directamente en Upstash Redis.',
          storage: 'upstash',
        };
      }
    } catch (upstashErr) {}

    // Respaldo local
    saveSyncKey(normalizedKey);
    const now = new Date().toISOString();
    setLastSyncedTime(now);
    return {
      success: true,
      syncedAt: now,
      message: 'Guardado localmente listo para sincronizar con la nube.',
    };
  }
}

/**
 * Load calibration weights, learning logs, and match hit/miss statuses from the cloud.
 * Features dual GET + POST retry with cache-busting for maximum mobile device reliability.
 */
export async function loadFromCloud(syncKey: string): Promise<CloudSyncResponse> {
  const normalizedKey = syncKey.trim().toLowerCase();
  if (!normalizedKey) {
    throw new Error('Ingresa el correo con el que guardaste tus datos.');
  }

  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const timestamp = Date.now();
  let res: Response | null = null;
  let lastErrorMsg = '';

  // Attempt 1: GET request with explicit no-cache and anti-cache timestamp
  try {
    res = await fetch(`${base}/api/tennis/cloud-sync/load?syncKey=${encodeURIComponent(normalizedKey)}&_t=${timestamp}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
      },
      cache: 'no-store',
    });
  } catch (err: any) {
    lastErrorMsg = extractErrorMessage(err);
  }

  // Attempt 2: If GET failed (CORS/proxy/network quirk on mobile), retry with POST JSON body
  if (!res || (!res.ok && res.status !== 404)) {
    try {
      res = await fetch(`${base}/api/tennis/cloud-sync/load`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache',
        },
        cache: 'no-store',
        body: JSON.stringify({ syncKey: normalizedKey, _t: timestamp }),
      });
    } catch (err: any) {
      lastErrorMsg = extractErrorMessage(err) || lastErrorMsg;
    }
  }

  // Fallback directo a Upstash Redis
  if (!res || !res.ok) {
    try {
      const upstashProfile = await loadProfileFromUpstash(normalizedKey);
      if (upstashProfile) {
        const safeWeights: ModelWeights = {
          ...DEFAULT_MODEL_WEIGHTS,
          ...(upstashProfile.weights || {}),
        };
        saveSyncKey(normalizedKey);
        if (upstashProfile.lastSyncedAt) setLastSyncedTime(upstashProfile.lastSyncedAt);
        if (typeof upstashProfile.bankroll === 'number') saveBankroll(upstashProfile.bankroll);
        if (upstashProfile.riskSettings) saveRiskProfileSettings(upstashProfile.riskSettings);
        if (upstashProfile.semaphoreThresholds) saveSemaphoreThresholds(upstashProfile.semaphoreThresholds);

        return {
          success: true,
          isNewAccount: false,
          message: `Perfil recuperado con éxito desde Upstash Redis: ${(upstashProfile.feedbackLogs || []).length} partidos validados e iteración #${safeWeights.iterationsCount || 0}.`,
          weights: safeWeights,
          feedbackLogs: upstashProfile.feedbackLogs || [],
          matchFeedbacks: upstashProfile.matchFeedbacks || {},
          pushSettings: upstashProfile.pushSettings,
          bankroll: upstashProfile.bankroll,
          riskSettings: upstashProfile.riskSettings,
          semaphoreThresholds: upstashProfile.semaphoreThresholds,
          syncedAt: upstashProfile.lastSyncedAt || new Date().toISOString(),
          storage: 'upstash',
        };
      }
    } catch (upstashErr) {}

    // Fallback to local profile cache if network is down on mobile
    if (typeof window !== 'undefined') {
      try {
        const localCached = localStorage.getItem(`ace_cloud_profile_${normalizedKey}`);
        if (localCached) {
          const parsed = JSON.parse(localCached);
          if (parsed && (parsed.weights || parsed.feedbackLogs)) {
            saveSyncKey(normalizedKey);
            return {
              success: true,
              isNewAccount: false,
              message: `Datos recuperados del perfil local guardado para ${normalizedKey}.`,
              weights: parsed.weights || DEFAULT_MODEL_WEIGHTS,
              feedbackLogs: parsed.feedbackLogs || [],
              matchFeedbacks: parsed.matchFeedbacks || {},
              pushSettings: parsed.pushSettings,
              syncedAt: parsed.syncedAt || new Date().toISOString(),
            };
          }
        }
      } catch (cacheErr) {}
    }
  }

  if (!res) {
    throw new Error(
      lastErrorMsg
        ? `Error al conectar con la nube: ${lastErrorMsg}`
        : 'Error al conectar con la nube. Por favor verifica tu conexión a internet.'
    );
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = extractErrorMessage(err) || 'Error al conectar con la nube.';
    throw new Error(msg);
  }

  const data = await res.json().catch(() => ({}));
  const safeWeights: ModelWeights = {
    ...DEFAULT_MODEL_WEIGHTS,
    ...(data.weights || {}),
  };

  saveSyncKey(normalizedKey);
  if (data.syncedAt) setLastSyncedTime(data.syncedAt);

  // Restore bankroll and settings if available
  if (typeof data.bankroll === 'number' && data.bankroll > 0) {
    saveBankroll(data.bankroll);
  }
  if (data.riskSettings) {
    saveRiskProfileSettings(data.riskSettings);
  }
  if (data.semaphoreThresholds) {
    saveSemaphoreThresholds(data.semaphoreThresholds);
  }

  // Cache in localStorage under this email
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`ace_cloud_profile_${normalizedKey}`, JSON.stringify(data));
    } catch (e) {}
  }

  return {
    success: true,
    isNewAccount: Boolean(data.isNew),
    message: data.message,
    weights: safeWeights,
    feedbackLogs: data.feedbackLogs || [],
    matchFeedbacks: data.matchFeedbacks || {},
    pushSettings: data.pushSettings,
    bankroll: data.bankroll,
    riskSettings: data.riskSettings,
    semaphoreThresholds: data.semaphoreThresholds,
    storage: data.storage,
    syncedAt: data.syncedAt,
  };
}

/**
 * Seamless 1-click sync handler:
 * If cloud has data for this email -> downloads and restores everything.
 * If cloud is empty for this email -> uploads current local state so it is stored in the cloud.
 * Always binds the email for automatic background sync on every Hit/Miss.
 */
export async function connectAndSyncEmail(
  email: string,
  localWeights: ModelWeights,
  localFeedbackLogs: FeedbackLogEntry[],
  localMatchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
  localPushSettings?: PushNotificationSettings
): Promise<{
  action: 'restored' | 'uploaded';
  weights?: ModelWeights;
  feedbackLogs?: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  syncedAt: string;
  totalLogs: number;
  message?: string;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('Por favor escribe un correo electrónico válido (ejemplo: usuario@gmail.com).');
  }

  saveSyncKey(normalizedEmail);

  // Try to load existing data from cloud first
  const cloudData = await loadFromCloud(normalizedEmail);
  if (cloudData.success && cloudData.weights) {
    const cloudLogs = cloudData.feedbackLogs || [];
    const cloudIter = cloudData.weights.iterationsCount || 0;
    const localIter = localWeights.iterationsCount || 0;

    // If cloud has existing calibrated logs, restore them to this device
    if (!cloudData.isNewAccount && (cloudIter > 0 || cloudLogs.length > 0)) {
      return {
        action: 'restored',
        weights: cloudData.weights,
        feedbackLogs: cloudLogs,
        matchFeedbacks: cloudData.matchFeedbacks || {},
        pushSettings: cloudData.pushSettings,
        syncedAt: cloudData.syncedAt || new Date().toISOString(),
        totalLogs: cloudLogs.length,
        message: cloudData.message,
      };
    }
  }

  // If cloud account is new or local has more calibration data, save local state into the cloud profile
  const saveResult = await saveToCloud(
    normalizedEmail,
    localWeights,
    localFeedbackLogs,
    localMatchFeedbacks,
    localPushSettings
  );

  return {
    action: 'uploaded',
    weights: localWeights,
    feedbackLogs: localFeedbackLogs,
    matchFeedbacks: localMatchFeedbacks,
    pushSettings: localPushSettings,
    syncedAt: saveResult.syncedAt || new Date().toISOString(),
    totalLogs: localFeedbackLogs.length,
    message: saveResult.message,
  };
}

/**
 * Automatically saves to cloud in the background if user has connected an email.
 */
export async function autoSaveIfEmailConfigured(
  weights: ModelWeights,
  feedbackLogs: FeedbackLogEntry[],
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
  pushSettings?: PushNotificationSettings
): Promise<boolean> {
  const email = getSavedSyncKey();
  if (!email || !email.includes('@')) {
    return false;
  }

  try {
    await saveToCloud(email, weights, feedbackLogs, matchFeedbacks, pushSettings);
    return true;
  } catch (e) {
    console.warn('Silent auto-sync error:', e);
    return false;
  }
}
