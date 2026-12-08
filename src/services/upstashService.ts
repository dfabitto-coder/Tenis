import { Redis } from '@upstash/redis';
import fs from 'fs';
import path from 'path';
import { ModelWeights, FeedbackLogEntry, PushNotificationSettings, ShadowBet } from '../types/tennis.js';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import { mergeShadowBets } from '../utils/betProfit.js';

export interface UserSyncProfile {
  syncKey: string;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  bankroll?: number;
  riskSettings?: any;
  semaphoreThresholds?: any;
  shadowBets?: ShadowBet[];
  activeGreenPicks?: any[];
  activeEvaluatedCount?: number;
  activeGreenUpdatedAtMs?: number;
  oddsApiKey?: string;
  lastSyncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export function normalizeSyncKey(key: string): string {
  return String(key || '').trim().toLowerCase();
}

export interface UpstashConfig {
  url: string;
  token: string;
}

export const DEFAULT_UPSTASH_CONFIG: UpstashConfig = {
  url: 'https://maximum-kitten-152162.upstash.io',
  token: 'gQAAAAAAAlJiAAIgcDE1MGQyNzhkZTVjNGY0NTIzYjExMTEwMDlmZDAyMWJkZg',
};

let cachedRedisClient: Redis | null = null;
let cachedConfigKey = '';

// Load runtime Upstash credentials from env, viteEnv, local config file, or default credentials
export function getUpstashConfig(): UpstashConfig | null {
  const env: Record<string, any> = typeof process !== 'undefined' && process.env ? process.env : {};
  let viteEnv: Record<string, any> = {};
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
      viteEnv = (import.meta as any).env;
    }
  } catch {}

  let url = (
    env.UPSTASH_REDIS_REST_URL ||
    viteEnv.VITE_UPSTASH_REDIS_REST_URL ||
    ''
  ).trim();

  let token = (
    env.UPSTASH_REDIS_REST_TOKEN ||
    viteEnv.VITE_UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();

  // If not found in env, check local saved file if running in node/express
  if ((!url || !token) && typeof fs !== 'undefined' && fs.existsSync) {
    const configPath = path.join(process.cwd(), 'upstash_config.json');
    const tmpPath = path.join('/tmp', 'upstash_config.json');
    for (const p of [configPath, tmpPath]) {
      try {
        if (fs.existsSync(p)) {
          const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
          if (parsed?.url && parsed?.token) {
            url = parsed.url.trim();
            token = parsed.token.trim();
            break;
          }
        }
      } catch {}
    }
  }

  // If in browser, check localStorage
  if ((!url || !token) && typeof window !== 'undefined' && window.localStorage) {
    try {
      const saved = localStorage.getItem('acepredict_upstash_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.url && parsed?.token) {
          url = parsed.url.trim();
          token = parsed.token.trim();
        }
      }
    } catch {}
  }

  // Fallback to default configured Upstash credentials
  if (!url) url = DEFAULT_UPSTASH_CONFIG.url;
  if (!token) token = DEFAULT_UPSTASH_CONFIG.token;

  if (url && token) {
    return { url, token };
  }

  return null;
}

export function saveRuntimeUpstashConfig(url: string, token: string): void {
  const cleanUrl = url.trim();
  const cleanToken = token.trim();
  if (!cleanUrl || !cleanToken) return;

  // Save to browser localStorage if available
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.setItem('acepredict_upstash_config', JSON.stringify({ url: cleanUrl, token: cleanToken }));
    } catch {}
  }

  // Save to disk if available
  try {
    const raw = JSON.stringify({ url: cleanUrl, token: cleanToken, updatedAt: new Date().toISOString() }, null, 2);
    fs.writeFileSync(path.join('/tmp', 'upstash_config.json'), raw, 'utf-8');
    fs.writeFileSync(path.join(process.cwd(), 'upstash_config.json'), raw, 'utf-8');
  } catch {}

  // Invalidate cached client
  cachedRedisClient = null;
  cachedConfigKey = '';
}

export function isUpstashConfigured(): boolean {
  return getUpstashConfig() !== null;
}

export function getUpstashRedis(): Redis | null {
  const config = getUpstashConfig();
  if (!config) return null;

  const key = `${config.url}::${config.token}`;
  if (cachedRedisClient && cachedConfigKey === key) {
    return cachedRedisClient;
  }

  try {
    cachedRedisClient = new Redis({
      url: config.url,
      token: config.token,
    });
    cachedConfigKey = key;
    return cachedRedisClient;
  } catch (err) {
    console.error('[Upstash] Error inicializando cliente Redis:', err);
    return null;
  }
}

// Helpers for local JSON file fallback
function loadLocalDB(): Record<string, UserSyncProfile> {
  const paths = [
    path.join(process.cwd(), 'cloud_sync_db.json'),
    path.join(process.cwd(), 'cloud_sync_db.backup.json'),
    path.join('/tmp', 'cloud_sync_db.json'),
  ];
  for (const p of paths) {
    try {
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {}
  }
  return {};
}

function saveLocalDB(db: Record<string, UserSyncProfile>) {
  const raw = JSON.stringify(db, null, 2);
  try {
    fs.writeFileSync(path.join('/tmp', 'cloud_sync_db.json'), raw, 'utf-8');
  } catch {}
  try {
    fs.writeFileSync(path.join(process.cwd(), 'cloud_sync_db.json'), raw, 'utf-8');
  } catch {}
}

/**
 * Save user profile to Upstash Redis (and mirror to local cache).
 */
export async function saveProfileToUpstash(profile: UserSyncProfile): Promise<boolean> {
  const syncKey = normalizeSyncKey(profile.syncKey);
  if (!syncKey) return false;

  const now = new Date().toISOString();
  const redis = getUpstashRedis();

  // Load existing profile to merge non-destructively
  let existing: UserSyncProfile | null = null;
  if (redis) {
    try {
      existing = (await redis.get<UserSyncProfile>(`profile:${syncKey}`)) || null;
    } catch (e) {
      console.warn('[Upstash] Aviso leyendo perfil previo:', e);
    }
  }

  if (!existing) {
    const localDb = loadLocalDB();
    existing = localDb[syncKey] || null;
  }

  // Merge logs
  const logsMap = new Map<string, FeedbackLogEntry>();
  (existing?.feedbackLogs || []).forEach((l) => {
    const id = l.id || `${l.matchId}_${l.timestamp}`;
    logsMap.set(id, l);
  });
  (profile.feedbackLogs || []).forEach((l) => {
    const id = l.id || `${l.matchId}_${l.timestamp}`;
    logsMap.set(id, l);
  });
  const finalLogs = Array.from(logsMap.values()).sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  // Merge match feedbacks
  const finalFeedbacks = {
    ...(existing?.matchFeedbacks || {}),
    ...(profile.matchFeedbacks || {}),
  };

  // Merge weights by iteration count
  const existingIter = existing?.weights?.iterationsCount || 0;
  const incomingIter = profile.weights?.iterationsCount || 0;
  let finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(profile.weights || {}) };
  if (existingIter > incomingIter) {
    finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(existing?.weights || {}) };
  }

  const existingPush = existing?.pushSettings;
  const sameScheduleConfig =
    existingPush &&
    JSON.stringify({
      h: existingPush.checkHours || [],
      f: existingPush.checkFrequency || 3,
      tz: existingPush.userTimeZone || 'America/Bogota',
    }) ===
      JSON.stringify({
        h: profile.pushSettings?.checkHours || existingPush.checkHours || [],
        f: profile.pushSettings?.checkFrequency || existingPush.checkFrequency || 3,
        tz: profile.pushSettings?.userTimeZone || existingPush.userTimeZone || 'America/Bogota',
      });

  const mergedSlots = sameScheduleConfig
    ? {
        ...(existingPush?.lastExecutedSlots || {}),
        ...(profile.pushSettings?.lastExecutedSlots || {}),
      }
    : (profile.pushSettings?.lastExecutedSlots ?? {});

  const mergedNotified = Array.from(
    new Set([
      ...(((profile.pushSettings as any)?.lastNotifiedMatchIds as string[]) || []),
      ...(((existingPush as any)?.lastNotifiedMatchIds as string[]) || []),
    ])
  ).slice(0, 100);

  const incomingPush = profile.pushSettings
    ? ({
        ...(existingPush || {}),
        ...profile.pushSettings,
        lastExecutedSlots: mergedSlots,
        lastNotifiedMatchIds: mergedNotified,
      } as any)
    : existingPush;

  const mergedProfile: UserSyncProfile = {
    syncKey,
    weights: finalWeights,
    feedbackLogs: finalLogs,
    matchFeedbacks: finalFeedbacks,
    pushSettings: incomingPush,
    bankroll: typeof profile.bankroll === 'number' ? profile.bankroll : (existing?.bankroll ?? 1000),
    riskSettings: profile.riskSettings || existing?.riskSettings || {},
    semaphoreThresholds: profile.semaphoreThresholds || existing?.semaphoreThresholds || {},
    shadowBets: mergeShadowBets(existing?.shadowBets, profile.shadowBets),
    activeGreenPicks: Array.isArray(profile.activeGreenPicks)
      ? profile.activeGreenPicks
      : existing?.activeGreenPicks,
    activeEvaluatedCount:
      typeof profile.activeEvaluatedCount === 'number'
        ? profile.activeEvaluatedCount
        : existing?.activeEvaluatedCount,
    activeGreenUpdatedAtMs:
      typeof profile.activeGreenUpdatedAtMs === 'number'
        ? profile.activeGreenUpdatedAtMs
        : existing?.activeGreenUpdatedAtMs,
    oddsApiKey: profile.oddsApiKey !== undefined ? profile.oddsApiKey : existing?.oddsApiKey,
    lastSyncedAt: now,
    updatedAt: now,
    createdAt: existing?.createdAt || now,
  };

  // 1. Mirror to local DB
  const localDb = loadLocalDB();
  localDb[syncKey] = mergedProfile;
  saveLocalDB(localDb);

  // 2. Persist to Upstash Redis
  if (redis) {
    try {
      await redis.set(`profile:${syncKey}`, mergedProfile);
      await redis.sadd('user_profile_keys', syncKey);
      return true;
    } catch (err: any) {
      console.error('[Upstash] Error guardando perfil en Redis:', err?.message || err);
      return false;
    }
  }

  return true;
}

/**
 * Load user profile from Upstash Redis (with seamless fallback and auto-seed from local cache).
 */
export async function loadProfileFromUpstash(syncKey: string): Promise<UserSyncProfile | null> {
  const key = normalizeSyncKey(syncKey);
  if (!key) return null;

  const redis = getUpstashRedis();

  if (redis) {
    try {
      const data = await redis.get<UserSyncProfile>(`profile:${key}`);
      if (data && typeof data === 'object') {
        // Also ensure key is in set
        redis.sadd('user_profile_keys', key).catch(() => {});
        return {
          ...data,
          syncKey: data.syncKey || key,
          weights: data.weights || DEFAULT_MODEL_WEIGHTS,
          feedbackLogs: data.feedbackLogs || [],
          matchFeedbacks: data.matchFeedbacks || {},
          shadowBets: data.shadowBets || [], // <--- AGREGADO AQUÍ
        };
      }
    } catch (err: any) {
      console.warn('[Upstash] Error leyendo perfil de Redis, usando respaldo local:', err?.message || err);
    }
  }

  // Fallback to local DB
  const localDb = loadLocalDB();
  let found = localDb[key];
  if (!found) {
    // Fuzzy matching for email dots/cases
    const cleanKey = key.replace(/\s+/g, '');
    for (const [k, v] of Object.entries(localDb)) {
      if (k.toLowerCase().trim() === cleanKey) {
        found = v;
        break;
      }
    }
  }

  if (found) {
    // Auto-seed into Upstash Redis if Redis is active
    if (redis) {
      redis.set(`profile:${key}`, found).catch(() => {});
      redis.sadd('user_profile_keys', key).catch(() => {});
    }
    return found;
  }

  return null;
}

/**
 * Get all available user profiles across Upstash Redis and local storage.
 */
export async function getAllUpstashProfiles(): Promise<UserSyncProfile[]> {
  const map = new Map<string, UserSyncProfile>();

  // 1. Load local cache
  const localDb = loadLocalDB();
  Object.values(localDb).forEach((p) => {
    if (p && p.syncKey) {
      map.set(normalizeSyncKey(p.syncKey), p);
    }
  });

  // 2. Load from Upstash Redis
  const redis = getUpstashRedis();
  if (redis) {
    try {
      const keys = await redis.smembers<string[]>('user_profile_keys');
      if (Array.isArray(keys) && keys.length > 0) {
        const pipeline = redis.pipeline();
        keys.forEach((k) => pipeline.get(`profile:${normalizeSyncKey(k)}`));
        const results = await pipeline.exec<UserSyncProfile[]>();
        results.forEach((p) => {
          if (p && p.syncKey) {
            map.set(normalizeSyncKey(p.syncKey), p);
          }
        });
      }
    } catch (err) {
      console.warn('[Upstash] Aviso al cargar lista completa de perfiles:', err);
    }
  }

  return Array.from(map.values());
}

/**
 * Migrates all profiles stored in cloud_sync_db.json directly to Upstash Redis.
 */
export async function migrateLocalProfilesToUpstash(): Promise<{
  totalMigrated: number;
  profiles: string[];
  success: boolean;
  message: string;
}> {
  const redis = getUpstashRedis();
  if (!redis) {
    return {
      totalMigrated: 0,
      profiles: [],
      success: false,
      message: 'Upstash no está configurado aún con URL y Token.',
    };
  }

  const localDb = loadLocalDB();
  const migrated: string[] = [];

  for (const [email, profile] of Object.entries(localDb)) {
    const key = normalizeSyncKey(email);
    if (!key || !profile) continue;

    try {
      await redis.set(`profile:${key}`, profile);
      await redis.sadd('user_profile_keys', key);
      migrated.push(key);
    } catch (err: any) {
      console.error(`[Upstash Migration] Error migrando ${key}:`, err?.message || err);
    }
  }

  return {
    totalMigrated: migrated.length,
    profiles: migrated,
    success: true,
    message: `Se migraron con éxito ${migrated.length} perfiles a Upstash Redis: ${migrated.join(', ')}`,
  };
}

/**
 * Mark a schedule slot as executed so it does not send twice for the same HH:MM slot.
 */
export async function markScheduleSlotExecutedInUpstash(
  syncKey: string,
  slotTime: string,
  slotToken: string
): Promise<void> {
  const key = normalizeSyncKey(syncKey);
  const profile = await loadProfileFromUpstash(key);
  if (!profile) return;

  const existingPush: any = profile.pushSettings || { enabled: true };
  const updatedSlots = {
    ...(existingPush.lastExecutedSlots || {}),
    [slotTime]: slotToken,
  };

  const updatedPush = {
    ...existingPush,
    lastExecutedSlots: updatedSlots,
  };

  profile.pushSettings = updatedPush as any;
  profile.updatedAt = new Date().toISOString();

  await saveProfileToUpstash(profile);
}