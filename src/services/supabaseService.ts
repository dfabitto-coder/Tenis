import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ModelWeights, FeedbackLogEntry, PushNotificationSettings } from '../types/tennis';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine';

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
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseCredentials(): { url: string; key: string } {
  // Support both Node.js (process.env) and browser/Vite (import.meta.env)
  const env: Record<string, any> = typeof process !== 'undefined' && process.env ? process.env : {};
  let viteEnv: Record<string, any> = {};
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
      viteEnv = (import.meta as any).env;
    }
  } catch {}

  const url =
    env.SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    viteEnv.SUPABASE_URL ||
    viteEnv.VITE_SUPABASE_URL ||
    '';

  const key =
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    viteEnv.SUPABASE_SERVICE_ROLE_KEY ||
    viteEnv.SUPABASE_KEY ||
    viteEnv.SUPABASE_ANON_KEY ||
    viteEnv.VITE_SUPABASE_ANON_KEY ||
    '';

  return {
    url: String(url).trim(),
    key: String(key).trim(),
  };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseCredentials();
  return Boolean(url && key && url.startsWith('http') && !url.includes('YOUR_SUPABASE'));
}

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const { url, key } = getSupabaseCredentials();
  if (!url || !key || !url.startsWith('http')) return null;

  try {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    return cachedClient;
  } catch (err) {
    console.error('[Supabase] Error inicializando cliente:', err);
    return null;
  }
}

/**
 * Normaliza el correo / clave de sincronización
 */
export function normalizeSyncKey(key: string): string {
  return String(key || '').trim().toLowerCase();
}

/**
 * Guarda o actualiza el perfil en la tabla 'user_sync_profiles' de Supabase
 */
export async function saveProfileToSupabase(profile: UserSyncProfile): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  const syncKey = normalizeSyncKey(profile.syncKey);
  if (!syncKey) return false;

  const now = new Date().toISOString();

  try {
    // 1. Verificar si ya existe para combinar historiales
    const existing = await loadProfileFromSupabase(syncKey);
    let finalLogs = profile.feedbackLogs || [];
    let finalFeedbacks = profile.matchFeedbacks || {};
    let finalWeights = profile.weights || DEFAULT_MODEL_WEIGHTS;

    if (existing) {
      // Merge logs sin perder partidos previos
      const logsMap = new Map<string, FeedbackLogEntry>();
      (existing.feedbackLogs || []).forEach((l) => {
        const id = l.id || `${l.matchId}_${l.timestamp}`;
        logsMap.set(id, l);
      });
      (profile.feedbackLogs || []).forEach((l) => {
        const id = l.id || `${l.matchId}_${l.timestamp}`;
        logsMap.set(id, l);
      });
      finalLogs = Array.from(logsMap.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );

      finalFeedbacks = {
        ...(existing.matchFeedbacks || {}),
        ...(profile.matchFeedbacks || {}),
      };

      // Conservar los pesos con mayor número de iteraciones
      const existingIter = existing.weights?.iterationsCount || 0;
      const incomingIter = profile.weights?.iterationsCount || 0;
      if (incomingIter >= existingIter) {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(profile.weights || {}) };
      } else {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(existing.weights || {}) };
      }
    }

    const payload = {
      sync_key: syncKey,
      weights: finalWeights,
      feedback_logs: finalLogs,
      match_feedbacks: finalFeedbacks,
      push_settings: profile.pushSettings || existing?.pushSettings || {},
      bankroll: profile.bankroll ?? existing?.bankroll ?? 1000,
      risk_settings: profile.riskSettings || existing?.riskSettings || {},
      semaphore_thresholds: profile.semaphoreThresholds || existing?.semaphoreThresholds || {},
      updated_at: now,
    };

    const { error } = await client
      .from('user_sync_profiles')
      .upsert(payload, { onConflict: 'sync_key' });

    if (error) {
      console.error('[Supabase] Error en upsert user_sync_profiles:', error.message || error);
      return false;
    }

    return true;
  } catch (err: any) {
    console.error('[Supabase] Excepción al guardar perfil:', err?.message || err);
    return false;
  }
}

/**
 * Carga el perfil desde Supabase por syncKey (correo electrónico)
 */
export async function loadProfileFromSupabase(syncKey: string): Promise<UserSyncProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const key = normalizeSyncKey(syncKey);
  if (!key) return null;

  try {
    // 1. Búsqueda exacta
    const { data, error } = await client
      .from('user_sync_profiles')
      .select('*')
      .eq('sync_key', key)
      .maybeSingle();

    if (error) {
      console.warn('[Supabase] Error consultando user_sync_profiles:', error.message || error);
    }

    if (data) {
      return {
        syncKey: data.sync_key,
        weights: data.weights || DEFAULT_MODEL_WEIGHTS,
        feedbackLogs: data.feedback_logs || [],
        matchFeedbacks: data.match_feedbacks || {},
        pushSettings: data.push_settings,
        bankroll: typeof data.bankroll === 'number' ? data.bankroll : 1000,
        riskSettings: data.risk_settings,
        semaphoreThresholds: data.semaphore_thresholds,
        lastSyncedAt: data.updated_at,
        createdAt: data.created_at,
      };
    }

    // 2. Búsqueda flexible ilike (si hay variaciones de mayúsculas o espacios)
    const { data: fuzzyData } = await client
      .from('user_sync_profiles')
      .select('*')
      .ilike('sync_key', `%${key}%`)
      .limit(1);

    if (fuzzyData && fuzzyData.length > 0) {
      const match = fuzzyData[0];
      return {
        syncKey: match.sync_key,
        weights: match.weights || DEFAULT_MODEL_WEIGHTS,
        feedbackLogs: match.feedback_logs || [],
        matchFeedbacks: match.match_feedbacks || {},
        pushSettings: match.push_settings,
        bankroll: typeof match.bankroll === 'number' ? match.bankroll : 1000,
        riskSettings: match.risk_settings,
        semaphoreThresholds: match.semaphore_thresholds,
        lastSyncedAt: match.updated_at,
        createdAt: match.created_at,
      };
    }

    return null;
  } catch (err: any) {
    console.error('[Supabase] Excepción en loadProfileFromSupabase:', err?.message || err);
    return null;
  }
}
