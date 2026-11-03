import webpush from 'web-push';
import fs from 'fs';
import path from 'path';
import {
  loadProfileFromUpstash,
  getAllUpstashProfiles,
  saveProfileToUpstash,
  isUpstashConfigured,
  normalizeSyncKey,
} from './upstashService.js';
import { fetchUpcomingMatchesFromEspnDirect, getRealNowMs, updateRealClockFromClient } from './espnLiveService.js';
import { computeMatchPrediction, DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import {
  buildMatchOddsComparison,
  BOOKMAKER_DISPLAY_NAMES,
  DEFAULT_RISK_PROFILE_SETTINGS,
  DEFAULT_SEMAPHORE_THRESHOLDS,
  DEFAULT_BANKROLL,
  RiskProfileSettings,
  SemaphoreThresholds,
  BookmakerDetail,
} from './oddsService.js';
import { ModelWeights, TennisMatch } from '../types/tennis.js';
import { INITIAL_REAL_MATCHES } from '../data/realTennisData.js';

export const DEFAULT_VAPID_PUBLIC_KEY =
  'BOTJJVZA41ZUpyA_TIfN5x3D5RNadMtSfa3qhtoFjoXTAnqvs9kAiMFaEVy98NgldMe0JqNOJHa8t7Gb_hD8Hpo';
const DEFAULT_VAPID_PRIVATE_KEY =
  '8Gc0IrBBAVbZFaSz2TVNvoKYFU7jIJqgnlVLfdFDRA0';

export function getVapidKeys() {
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const publicKey = (env.VAPID_PUBLIC_KEY || env.VITE_VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY).trim();
  const privateKey = (env.VAPID_PRIVATE_KEY || DEFAULT_VAPID_PRIVATE_KEY).trim();
  const subject = (env.VAPID_SUBJECT || 'mailto:alertas@acepredict.app').trim();
  return { publicKey, privateKey, subject };
}

let vapidInitialized = false;
function ensureVapidConfigured() {
  if (vapidInitialized) return;
  try {
    const { publicKey, privateKey, subject } = getVapidKeys();
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidInitialized = true;
  } catch (err) {
    console.warn('[WebPush] Error configurando VAPID:', err);
  }
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  syncKey?: string;
  riskSettings?: RiskProfileSettings;
  semaphoreThresholds?: SemaphoreThresholds;
  bankroll?: number;
  oddsApiKey?: string;
  weights?: ModelWeights;
  notifiedMatchIds?: string[];
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

let memorySubs: Record<string, StoredPushSubscription> = {};

function endpointToSubId(endpoint: string): string {
  let hash = 0;
  for (let i = 0; i < endpoint.length; i++) {
    hash = (hash << 5) - hash + endpoint.charCodeAt(i);
    hash |= 0;
  }
  const tail = endpoint.slice(-28).replace(/[^a-zA-Z0-9_-]/g, '');
  return `sub_${Math.abs(hash)}_${tail}`;
}

function loadLocalSubscriptions(): Record<string, StoredPushSubscription> {
  let subs: Record<string, StoredPushSubscription> = {};
  const paths = [
    path.join(process.cwd(), 'push_subscriptions.json'),
    path.join('/tmp', 'push_subscriptions.json'),
  ];
  for (const p of paths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          subs = { ...subs, ...parsed };
        }
      }
    } catch {}
  }
  return { ...subs, ...memorySubs };
}

function saveLocalSubscriptions(subs: Record<string, StoredPushSubscription>) {
  memorySubs = subs;
  const raw = JSON.stringify(subs, null, 2);
  try {
    fs.writeFileSync(path.join('/tmp', 'push_subscriptions.json'), raw, 'utf-8');
  } catch {}
  try {
    fs.writeFileSync(path.join(process.cwd(), 'push_subscriptions.json'), raw, 'utf-8');
  } catch {}
}

export async function savePushSubscription(input: {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  syncKey?: string;
  riskSettings?: RiskProfileSettings;
  semaphoreThresholds?: SemaphoreThresholds;
  bankroll?: number;
  oddsApiKey?: string;
  weights?: ModelWeights;
  userAgent?: string;
}): Promise<StoredPushSubscription> {
  const { subscription, syncKey, riskSettings, semaphoreThresholds, bankroll, oddsApiKey, weights, userAgent } = input;
  const subId = endpointToSubId(subscription.endpoint);
  const now = new Date().toISOString();

  const localSubs = loadLocalSubscriptions();
  const existing = localSubs[subId];

  const record: StoredPushSubscription = {
    id: subId,
    endpoint: subscription.endpoint,
    keys: subscription.keys,
    syncKey: syncKey || existing?.syncKey || '',
    riskSettings: riskSettings || existing?.riskSettings || DEFAULT_RISK_PROFILE_SETTINGS,
    semaphoreThresholds: semaphoreThresholds || existing?.semaphoreThresholds || DEFAULT_SEMAPHORE_THRESHOLDS,
    bankroll: typeof bankroll === 'number' ? bankroll : (existing?.bankroll ?? DEFAULT_BANKROLL),
    oddsApiKey: oddsApiKey || existing?.oddsApiKey || '',
    weights: weights || existing?.weights || DEFAULT_MODEL_WEIGHTS,
    notifiedMatchIds: existing?.notifiedMatchIds || [],
    userAgent: userAgent || existing?.userAgent || '',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  localSubs[subId] = record;
  saveLocalSubscriptions(localSubs);

  if (isUpstashConfigured()) {
    (async () => {
      try {
        if (record.syncKey) {
          const profile = await loadProfileFromUpstash(record.syncKey);
          if (profile) {
            profile.pushSettings = {
              ...(profile.pushSettings || { enabled: true }),
            } as any;
            profile.updatedAt = now;
            await saveProfileToUpstash(profile);
          }
        }
      } catch (err) {
        console.warn('[WebPush] Background Upstash sync warning:', err);
      }
    })().catch(() => {});
  }

  return record;
}

export async function getAllPushSubscriptions(): Promise<StoredPushSubscription[]> {
  const map = new Map<string, StoredPushSubscription>();
  const localSubs = loadLocalSubscriptions();
  Object.values(localSubs).forEach((s) => {
    if (s && s.endpoint && s.keys?.p256dh && s.keys?.auth) {
      map.set(s.id || endpointToSubId(s.endpoint), s);
    }
  });

  return Array.from(map.values());
}

async function removeExpiredSubscription(subId: string) {
  const localSubs = loadLocalSubscriptions();
  delete localSubs[subId];
  saveLocalSubscriptions(localSubs);
}

async function updateSubscriptionNotifiedMatches(subId: string, notifiedMatchIds: string[]) {
  const trimmed = Array.from(new Set(notifiedMatchIds)).slice(-150);
  const localSubs = loadLocalSubscriptions();
  if (localSubs[subId]) {
    localSubs[subId].notifiedMatchIds = trimmed;
    localSubs[subId].updatedAt = new Date().toISOString();
    saveLocalSubscriptions(localSubs);
  }
}

export async function sendWebPushNotification(
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: {
    title: string;
    body: string;
    tag?: string;
    url?: string;
    matchId?: string;
    icon?: string;
    badge?: string;
  },
  subId?: string
): Promise<{ sent: boolean; expired?: boolean; error?: string }> {
  ensureVapidConfigured();
  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: sub.keys,
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        icon: payload.icon || '/pwa-192x192.png',
        badge: payload.badge || '/favicon.ico',
        tag: payload.tag || `acepredict-${Date.now()}`,
        url: payload.url || '/',
        matchId: payload.matchId || null,
      }),
      {
        TTL: 60 * 60 * 12,
        urgency: 'high',
      }
    );
    return { sent: true };
  } catch (err: any) {
    const statusCode = err?.statusCode || err?.status;
    if (statusCode === 404 || statusCode === 410) {
      if (subId) await removeExpiredSubscription(subId);
      return { sent: false, expired: true, error: 'Suscripción expirada (410 Gone)' };
    }
    return { sent: false, error: err?.message || 'Error enviando Web Push' };
  }
}

let cronOddsCache: {
  timestamp: number;
  events: any[];
  remaining: number | null;
  used: number | null;
  cacheKey: string;
} = {
  timestamp: 0,
  events: [],
  remaining: null,
  used: null,
  cacheKey: '',
};

const CRON_ODDS_CACHE_TTL_MS = 25 * 60 * 1000;

function cleanPlayerName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, '')
    .trim();
}

function nameMatches(fullName: string, targetName: string): boolean {
  const c1 = cleanPlayerName(fullName);
  const c2 = cleanPlayerName(targetName);
  if (c1 === c2) return true;
  const tokens1 = c1.split(/\s+/).filter(Boolean);
  const tokens2 = c2.split(/\s+/).filter(Boolean);
  const lastName1 = tokens1[tokens1.length - 1];
  const lastName2 = tokens2[tokens2.length - 1];
  return Boolean(lastName1 && lastName2 && lastName1 === lastName2);
}

export async function fetchOddsEventsWithQuotaProtection(customApiKey?: string): Promise<{
  events: any[];
  remaining: number | null;
  used: number | null;
  fromCache: boolean;
}> {
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const apiKey = (customApiKey || env.ODDS_API_KEY || env.VITE_ODDS_API_KEY || '').trim();
  const now = Date.now();

  if (!apiKey) {
    return { events: [], remaining: null, used: null, fromCache: false };
  }

  if (
    cronOddsCache.events.length > 0 &&
    cronOddsCache.cacheKey === apiKey &&
    now - cronOddsCache.timestamp < CRON_ODDS_CACHE_TTL_MS
  ) {
    return {
      events: cronOddsCache.events,
      remaining: cronOddsCache.remaining,
      used: cronOddsCache.used,
      fromCache: true,
    };
  }

  const events: any[] = [];
  let remaining: number | null = null;
  let used: number | null = null;

  try {
    // 1. Obtener la lista de deportes activos para encontrar los torneos de tenis (No consume cuota)
    const sportsRes = await fetch(`https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(apiKey)}`);
    if (sportsRes.ok) {
      const sportsData = await sportsRes.json();
      
      // Filtrar todos los torneos activos que sean de tenis
      const activeTennisKeys = sportsData
        .filter((sport: any) => sport.group === 'Tennis' && sport.active)
        .map((sport: any) => sport.key);

      if (activeTennisKeys.length > 0) {
        // 2. Consultar las cuotas para cada torneo de tenis activo
        const fetchPromises = activeTennisKeys.map((key: string) =>
          fetch(
            `https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(
              apiKey
            )}&regions=eu,us,uk&markets=h2h`
          ).catch(() => null)
        );

        const results = await Promise.all(fetchPromises);

        for (const res of results) {
          if (res && res.ok) {
            const r = res.headers.get('x-requests-remaining');
            const u = res.headers.get('x-requests-used');
            if (r) remaining = parseInt(r, 10);
            if (u) used = parseInt(u, 10);
            
            const data = await res.json();
            if (Array.isArray(data)) {
              events.push(...data);
            }
          }
        }
      }
    }

    if (events.length > 0) {
      cronOddsCache = {
        timestamp: now,
        events,
        remaining,
        used,
        cacheKey: apiKey,
      };
    }
  } catch (err) {
    console.warn('[Cron Odds] Error consultando The Odds API:', err);
  }

  return { events, remaining, used, fromCache: false };
}

export interface ApostarPickSummary {
  matchId: string;
  tournament: string;
  matchTime: string;
  playerName: string;
  opponentName: string;
  bookmaker: string;
  odd: number;
  appProb: number;
  edge: number;
  kellyUnits: number;
  kellyPercent: number;
  isDoubleSignal: boolean;
  riskMode: string;
}

function formatMatchTimeForApp(
  isoDate?: string,
  scheduledFallback: string = 'Hoy',
  timeZone: string = 'America/Bogota',
  referenceNowMs?: number
): string {
  if (scheduledFallback.includes('Pospuesto') || scheduledFallback.includes('Lluvia')) {
    return 'Pospuesto • Pospuesto / Lluvia (A la espera de reanudación)';
  }

  if (!isoDate) {
    return `Hoy • ${scheduledFallback} (Tu hora local)`;
  }

  try {
    const matchDate = new Date(isoDate);
    if (isNaN(matchDate.getTime())) {
      return `Hoy • ${scheduledFallback} (Tu hora local)`;
    }

    const now = new Date(referenceNowMs ?? getRealNowMs());
    const diffMs = matchDate.getTime() - now.getTime();
    const diffMins = Math.round(diffMs / (1000 * 60));
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));

    let localTime = scheduledFallback;
    try {
      localTime = matchDate.toLocaleTimeString('es-CO', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      localTime = matchDate.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    }

    const dateKeyInTz = (d: Date) => {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(d);
      } catch {
        return d.toDateString();
      }
    };

    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const matchDayKey = dateKeyInTz(matchDate);
    const isToday = matchDayKey === dateKeyInTz(now);
    const isTomorrow = matchDayKey === dateKeyInTz(tomorrow);

    let day = 'Hoy';
    if (isToday) {
      day = 'Hoy';
    } else if (isTomorrow) {
      day = 'Mañana';
    } else {
      try {
        day = matchDate.toLocaleDateString('es-ES', {
          timeZone,
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        });
      } catch {
        day = matchDate.toLocaleDateString('es-ES', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        });
      }
    }
    day = day.charAt(0).toUpperCase() + day.slice(1);

    let countdown: string | null = null;
    if (diffMs > 0) {
      if (diffMins < 60) {
        countdown = `Comienza en ${diffMins} min`;
      } else if (diffHours < 24) {
        countdown = `En ${diffHours} ${diffHours === 1 ? 'hora' : 'horas'}`;
      }
    }

    const baseDisplay = `${day} • ${localTime} (Tu hora local)`;
    return countdown ? `${baseDisplay} • ${countdown}` : baseDisplay;
  } catch {
    return `Hoy • ${scheduledFallback} (Tu hora local)`;
  }
}

async function loadActiveUserScheduleAndProfile(): Promise<any | null> {
  const candidates: any[] = await getAllUpstashProfiles();

  if (candidates.length === 0) {
    const primary = await loadProfileFromUpstash('d.fabitto@gmail.com');
    if (primary) candidates.push(primary);
  }

  if (candidates.length === 0) return null;

  const getProfileClientMs = (p: any): number => {
    const cMs = Number(p?.pushSettings?.clientUpdatedAtMs || 0);
    return !isNaN(cMs) && cMs > 0 ? cMs : 0;
  };

  const getProfileTimestamp = (p: any): number => {
    const tStr =
      p?.pushSettings?.scheduleUpdatedAt ||
      p?.updatedAt ||
      p?.lastSyncedAt ||
      p?.createdAt ||
      '';
    const ms = Date.parse(tStr);
    return isNaN(ms) ? 0 : ms;
  };

  const withSchedule = candidates.filter(
    (c) => Array.isArray(c?.pushSettings?.checkHours) && c.pushSettings.checkHours.length > 0
  );

  const pool = withSchedule.length > 0 ? withSchedule : candidates;
  pool.sort((a, b) => {
    const clientDiff = getProfileClientMs(b) - getProfileClientMs(a);
    if (clientDiff !== 0) return clientDiff;
    return getProfileTimestamp(b) - getProfileTimestamp(a);
  });
  return pool[0];
}

async function markScheduleSlotExecuted(
  cloudProfile: any,
  slotTime: string,
  slotToken: string
): Promise<void> {
  const existingPush = cloudProfile?.pushSettings || {};
  const updatedSlots: Record<string, string> = {
    ...(existingPush.lastExecutedSlots || {}),
    [slotTime]: slotToken,
  };
  const updatedPush = {
    ...existingPush,
    lastExecutedSlots: updatedSlots,
  };

  const targetKey = normalizeSyncKey(cloudProfile?.syncKey || 'd.fabitto@gmail.com');
  const profileToSave = {
    ...cloudProfile,
    syncKey: targetKey,
    pushSettings: updatedPush,
    updatedAt: new Date().toISOString(),
  };

  await saveProfileToUpstash(profileToSave);

  if (targetKey !== 'd.fabitto@gmail.com') {
    const defaultProfile = await loadProfileFromUpstash('d.fabitto@gmail.com');
    if (defaultProfile) {
      defaultProfile.pushSettings = {
        ...(defaultProfile.pushSettings || { enabled: true }),
        lastExecutedSlots: updatedSlots,
      } as any;
      await saveProfileToUpstash(defaultProfile);
    }
  }
}

function getCurrentTimeInTimeZone(
  timeZone: string,
  referenceNowMs?: number
): {
  hour: number;
  minute: number;
  totalMinutes: number;
  dateStr: string;
  formattedTime: string;
} {
  const now = new Date(referenceNowMs ?? getRealNowMs());
  let hour = now.getUTCHours();
  let minute = now.getUTCMinutes();
  let year = String(now.getUTCFullYear());
  let month = String(now.getUTCMonth() + 1).padStart(2, '0');
  let day = String(now.getUTCDate()).padStart(2, '0');

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const hVal = parts.find((p) => p.type === 'hour')?.value;
    const mVal = parts.find((p) => p.type === 'minute')?.value;
    const yVal = parts.find((p) => p.type === 'year')?.value;
    const moVal = parts.find((p) => p.type === 'month')?.value;
    const dVal = parts.find((p) => p.type === 'day')?.value;

    if (hVal !== undefined) hour = parseInt(hVal, 10) % 24;
    if (mVal !== undefined) minute = parseInt(mVal, 10) % 60;
    if (yVal) year = yVal;
    if (moVal) month = moVal.padStart(2, '0');
    if (dVal) day = dVal.padStart(2, '0');
  } catch {}

  const pad2 = (n: number) => String(n).padStart(2, '0');
  return {
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    dateStr: `${year}-${month}-${day}`,
    formattedTime: `${pad2(hour)}:${pad2(minute)}`,
  };
}

export async function runCronCheckOddsAndNotify(options?: {
  forceResendAlreadyNotified?: boolean;
  checkScheduleWindow?: boolean;
  targetEndpoint?: string;
  overrideRiskSettings?: RiskProfileSettings;
  overrideSemaphoreThresholds?: SemaphoreThresholds;
  overridePushSettings?: any;
  overrideWeights?: ModelWeights;
  overrideBankroll?: number;
  overrideApiKey?: string;
  clientNowMs?: number;
}): Promise<{
  success: boolean;
  skippedBySchedule?: boolean;
  matchedSlot?: string;
  timestamp: string;
  matchesScanned: number;
  subscribersCount: number;
  apostarCount: number;
  apostarPicks: ApostarPickSummary[];
  notificationsSent: number;
  requestsRemaining: number | null;
  requestsUsed: number | null;
  fromOddsCache: boolean;
  message: string;
}> {
  if (options?.clientNowMs) {
    updateRealClockFromClient(options.clientNowMs);
  }

  const cloudProfile = await loadActiveUserScheduleAndProfile();
  const pushSettings = {
    ...(cloudProfile?.pushSettings || {}),
    ...(options?.overridePushSettings || {}),
  };

  // [FIX] Sanitizar Modo Sombra: eliminar apuestas fantasma sin telegramMessageId
  // (estas fueron guardadas por versiones anteriores que no validaban response.ok)
  if (cloudProfile?.shadowBets && Array.isArray(cloudProfile.shadowBets)) {
    const before = cloudProfile.shadowBets.length;
    cloudProfile.shadowBets = cloudProfile.shadowBets.filter(
      (b: any) => b && b.telegramMessageId !== undefined && b.telegramMessageId !== null
    );
    const after = cloudProfile.shadowBets.length;
    if (before !== after) {
      console.log(`[Modo Sombra] Limpiadas ${before - after} apuestas fantasma (sin telegramMessageId). Quedan ${after}.`);
      await saveProfileToUpstash(cloudProfile).catch((err) =>
        console.warn('[Modo Sombra] Error guardando limpieza en Upstash:', err)
      );
    }
  }

  let effectiveNowMs = options?.clientNowMs || getRealNowMs();
  if (
    !options?.clientNowMs &&
    pushSettings.clientUpdatedAtMs &&
    pushSettings.serverSavedAtMs
  ) {
    const offset = Number(pushSettings.clientUpdatedAtMs) - Number(pushSettings.serverSavedAtMs);
    // [FIX] Si el desfase es mayor a 1 día (24h), ignorarlo. 
    // Esto evita que el bot viaje al pasado si la app no se sincroniza.
    const MAX_ALLOWED_OFFSET_MS = 24 * 60 * 60 * 1000; 
    
    if (!isNaN(offset) && Math.abs(offset) < MAX_ALLOWED_OFFSET_MS) {
      effectiveNowMs = Date.now() + offset;
      updateRealClockFromClient(effectiveNowMs);
    } else if (Math.abs(offset) >= MAX_ALLOWED_OFFSET_MS) {
      console.warn(`[Reloj] Desfase de ${Math.round(offset / (1000*60*60))} horas detectado. Ignorando sincronización antigua y usando la hora real del servidor.`);
    }
  }

  const nowIso = new Date(effectiveNowMs).toISOString();
  let matchedSlot: string | undefined = undefined;

  if (options?.checkScheduleWindow && !options?.forceResendAlreadyNotified) {
    if (pushSettings.enabled === false) {
      return {
        success: true,
        skippedBySchedule: true,
        timestamp: nowIso,
        matchesScanned: 0,
        subscribersCount: 1,
        apostarCount: 0,
        apostarPicks: [],
        notificationsSent: 0,
        requestsRemaining: null,
        requestsUsed: null,
        fromOddsCache: true,
        message: 'Alertas automáticas desactivadas por el usuario.',
      };
    }

    const freq = Number(pushSettings.checkFrequency || 3);
    const rawHours: string[] =
      Array.isArray(pushSettings.checkHours) && pushSettings.checkHours.length > 0
        ? pushSettings.checkHours
        : ['10:00', '16:00', '22:00'];
    const activeHours = rawHours.slice(0, freq);
    const userTz = pushSettings.userTimeZone || 'America/Bogota';

    const { totalMinutes: currentTotalMinutes, dateStr: todayDateStr, formattedTime } =
      getCurrentTimeInTimeZone(userTz, effectiveNowMs);

    const scheduleVersion = String(
      pushSettings.clientUpdatedAtMs || pushSettings.scheduleUpdatedAt || 'v1'
    );
    const lastExecutedSlots: Record<string, string> = pushSettings.lastExecutedSlots || {};

    for (const rawSlot of activeHours) {
      const slotStr = String(rawSlot || '').trim();
      const [hPart, mPart] = slotStr.split(':');
      const parsedH = parseInt(hPart, 10);
      const parsedM = parseInt(mPart || '0', 10);
      if (isNaN(parsedH)) continue;

      const slotTotalMinutes = parsedH * 60 + (isNaN(parsedM) ? 0 : parsedM);
      const diffMinutes = currentTotalMinutes - slotTotalMinutes;

      const slotToken = `${todayDateStr}_${slotStr}_${scheduleVersion}`;
      if (diffMinutes >= 0 && diffMinutes <= 90 && lastExecutedSlots[slotStr] !== slotToken) {
        matchedSlot = slotStr;
        const mergedProfile = {
          ...(cloudProfile || { syncKey: 'd.fabitto@gmail.com' }),
          pushSettings,
        };
        await markScheduleSlotExecuted(mergedProfile, slotStr, slotToken);
        break;
      }
    }

    if (!matchedSlot) {
      return {
        success: true,
        skippedBySchedule: true,
        timestamp: nowIso,
        matchesScanned: 0,
        subscribersCount: 1,
        apostarCount: 0,
        apostarPicks: [],
        notificationsSent: 0,
        requestsRemaining: null,
        requestsUsed: null,
        fromOddsCache: true,
        message: `Hora actual (${formattedTime} en ${userTz}) fuera de ventana pendiente o ya ejecutada hoy para tus ${freq} horarios (${activeHours.join(', ')}). Cero peticiones de API consumidas.`,
      };
    }
  }

  let subscriptions = await getAllPushSubscriptions();
  if (options?.targetEndpoint) {
    subscriptions = subscriptions.filter((s) => s.endpoint === options.targetEndpoint);
  }

  const firstUserApiKey = subscriptions.find((s) => s.oddsApiKey)?.oddsApiKey;
  const { events: externalEvents, remaining, used, fromCache } =
    await fetchOddsEventsWithQuotaProtection(options?.overrideApiKey || firstUserApiKey);

  const allRawMatches = await fetchUpcomingMatchesFromEspnDirect();

  // [FIX] Diagnóstico: cuántos partidos y cuántos eventos de odds tenemos
  console.log(`[Diagnóstico] Ahora: ${nowIso}`);
  console.log(`[Diagnóstico] Partidos ESPN recibidos: ${allRawMatches.length}`);
  console.log(`[Diagnóstico] Eventos con cuotas disponibles: ${externalEvents.length}`);
  console.log(`[Diagnóstico] Cache de odds: ${fromCache ? 'SÍ' : 'NO'}`);

  // --- FIX 1: ELIMINAR PARTIDOS DUPLICADOS DE LA LISTA DE ESPN ---
  const uniqueMatchesMap = new Map<string, TennisMatch>();
  for (const m of allRawMatches) {
    if (m.status !== 'live' && m.status !== 'finished') {
      uniqueMatchesMap.set(m.id, m); 
    }
  }
  
  let rawMatches = Array.from(uniqueMatchesMap.values());
  if (rawMatches.length === 0) {
    const fallbackMap = new Map<string, TennisMatch>();
    for (const m of INITIAL_REAL_MATCHES) {
        if (m.status !== 'live' && m.status !== 'finished') {
            fallbackMap.set(m.id, m);
        }
    }
    rawMatches = Array.from(fallbackMap.values());
  }

  console.log(`[Diagnóstico] Partidos pre-partido a evaluar: ${rawMatches.length}`);

  const referenceRisk: RiskProfileSettings =
    options?.overrideRiskSettings ||
    (cloudProfile?.riskSettings && cloudProfile.riskSettings.activeMode
      ? cloudProfile.riskSettings
      : subscriptions[0]?.riskSettings || DEFAULT_RISK_PROFILE_SETTINGS);

  const referenceSemaphore: SemaphoreThresholds =
    options?.overrideSemaphoreThresholds ||
    (cloudProfile?.semaphoreThresholds &&
    (cloudProfile.semaphoreThresholds.greenEdge !== undefined ||
      cloudProfile.semaphoreThresholds.greenMinEdge !== undefined)
      ? cloudProfile.semaphoreThresholds
      : subscriptions[0]?.semaphoreThresholds || DEFAULT_SEMAPHORE_THRESHOLDS);

  const referenceWeights: ModelWeights =
    options?.overrideWeights ||
    cloudProfile?.weights ||
    subscriptions[0]?.weights ||
    DEFAULT_MODEL_WEIGHTS;

  const referenceBankroll: number =
    typeof options?.overrideBankroll === 'number'
      ? options.overrideBankroll
      : typeof cloudProfile?.bankroll === 'number'
      ? cloudProfile.bankroll
      : subscriptions[0]?.bankroll || DEFAULT_BANKROLL;

  const evaluateMatchesForUser = (
    userWeights: ModelWeights,
    userRisk: RiskProfileSettings,
    userSemaphore: SemaphoreThresholds,
    userBankroll: number
  ): ApostarPickSummary[] => {
    const picks: ApostarPickSummary[] = [];
    let matchesWithOdds = 0;

    for (const rawMatch of rawMatches) {
      const match = {
        ...rawMatch,
        aiPrediction: computeMatchPrediction(rawMatch, userWeights),
      };

      const p1Name = match.player1.name;
      const p2Name = match.player2.name;

      let matchedEvent: any = null;
      if (externalEvents.length > 0) {
        matchedEvent = externalEvents.find((evt) => {
          const h = evt.home_team || '';
          const a = evt.away_team || '';
          return (
            (nameMatches(h, p1Name) && nameMatches(a, p2Name)) ||
            (nameMatches(h, p2Name) && nameMatches(a, p1Name))
          );
        });
      }

      const availableBookmakers: BookmakerDetail[] = [];
      if (matchedEvent && Array.isArray(matchedEvent.bookmakers)) {
        for (const b of matchedEvent.bookmakers) {
          const key = (b.key || '').toLowerCase();
          const market = b.markets?.find((m: any) => m.key === 'h2h');
          if (!market || !Array.isArray(market.outcomes)) continue;

          let o1 = 0;
          let o2 = 0;
          for (const out of market.outcomes) {
            if (nameMatches(out.name, p1Name)) o1 = out.price;
            else if (nameMatches(out.name, p2Name)) o2 = out.price;
          }

          if (o1 > 1.01 && o2 > 1.01) {
            const displayName = BOOKMAKER_DISPLAY_NAMES[key] || b.title || key;
            availableBookmakers.push({
              key,
              name: displayName,
              p1: o1,
              p2: o2,
            });
          }
        }
      }

      if (availableBookmakers.length > 0) matchesWithOdds++;

      const comparison = buildMatchOddsComparison(
        match,
        availableBookmakers,
        availableBookmakers.length > 0,
        availableBookmakers.length > 0 ? 'The Odds API' : 'Consenso Multicasa',
        userBankroll,
        { remaining, used },
        userRisk,
        userSemaphore
      );

      const rec = comparison.recommendedPick;

      // [FIX] Log de diagnóstico por partido con cuotas (para depurar apostarCount=0)
      if (availableBookmakers.length > 0) {
        const statusLog = rec?.status || 'NONE';
        const edgeLog = rec?.edge != null ? Number(rec.edge).toFixed(2) : 'N/A';
        const oddLog = rec?.odd != null ? Number(rec.odd).toFixed(2) : 'N/A';
        console.log(
          `[Eval] ${p1Name} vs ${p2Name} | books=${availableBookmakers.length} | status=${statusLog} | edge=${edgeLog}% | odd=${oddLog}`
        );
      }

      if (rec && rec.status === 'APOSTAR' && rec.satisfiesActiveProfile !== false) {
        const userTz = pushSettings.userTimeZone || 'America/Bogota';
        const matchTime = formatMatchTimeForApp(
          match.isoDate,
          match.scheduledTime || 'Hoy',
          userTz,
          effectiveNowMs
        );
        picks.push({
          matchId: match.id,
          tournament: match.tournament,
          matchTime,
          playerName: rec.playerName,
          opponentName: rec.opponentName,
          bookmaker: rec.bookmaker,
          odd: rec.odd,
          appProb: rec.appProb,
          edge: rec.edge,
          kellyUnits: rec.kellyStakeUnits,
          kellyPercent: rec.kellyStakePercent,
          isDoubleSignal: rec.isDoubleSignal,
          riskMode: userRisk.activeMode === 'favoritos_seguros' ? 'Favoritos Seguros' : 'Value Puro',
        });
      }
    }

    console.log(
      `[Eval] Resumen: ${rawMatches.length} partidos | ${matchesWithOdds} con cuotas | ${picks.length} en APOSTAR.`
    );

    return picks.sort((a, b) => b.edge - a.edge);
  };

  let globalApostarPicks = evaluateMatchesForUser(
    referenceWeights,
    referenceRisk,
    referenceSemaphore,
    referenceBankroll
  );

  // --- FIX 2: ELIMINAR ALERTAS DUPLICADAS ANTES DE ENVIAR A TELEGRAM ---
  const uniquePicksMap = new Map<string, ApostarPickSummary>();
  for (const pick of globalApostarPicks) {
      const key = `${pick.matchId}_${pick.playerName}`;
      if (!uniquePicksMap.has(key)) {
          uniquePicksMap.set(key, pick);
      }
  }
  globalApostarPicks = Array.from(uniquePicksMap.values());

  // --- FIX 3: MEMORIA ESTRICTA (Evita enviar lo mismo si el cron corre de nuevo) ---
  const previouslyNotified = new Set<string>(pushSettings.lastNotifiedMatchIds || []);
  const picksBeforeDedup = globalApostarPicks.length;

  // [FIX] Respetar forceResendAlreadyNotified (antes se ignoraba)
  if (!options?.forceResendAlreadyNotified) {
    globalApostarPicks = globalApostarPicks.filter((p) => !previouslyNotified.has(p.matchId));
  }
  const picksAfterDedup = globalApostarPicks.length;
  if (picksBeforeDedup !== picksAfterDedup) {
    console.log(
      `[Dedup] ${picksBeforeDedup - picksAfterDedup} picks ya notificados previamente (memoria: ${previouslyNotified.size} IDs).`
    );
  }

  // NUEVO FIX 4: Limitar a máximo 3 alertas por ejecución para evitar bloqueo de Telegram
  const picksBeforeLimit = globalApostarPicks.length;
  globalApostarPicks = globalApostarPicks.slice(0, 3);
  if (picksBeforeLimit > 3) {
    console.log(`[Límite] ${picksBeforeLimit - 3} picks descartados por límite de 3 mensajes/ejecución.`);
  }

  let notificationsSent = 0;
  const newlyNotifiedIds: string[] = [];

  if (globalApostarPicks.length > 0) {
  const token = '8736180052:AAGqIjWCs2stWwZK3BO__Xv3wrOUZwLsbgI';
  const chatId = '5768108940';
    if (token && chatId) {
      for (const pick of globalApostarPicks) {
        const text =
          `🟢 <b>OPORTUNIDAD DETECTADA: APOSTAR</b>\n<i>Tenis • Alerta Automática</i>\n\n` +
          `🎾 <b>Partido:</b> ${pick.playerName} vs ${pick.opponentName}\n` +
          `🏆 <b>Torneo:</b> ${pick.tournament || 'ATP / WTA Tour'}\n` +
          `🕒 <b>Hora:</b> ${pick.matchTime || 'Hoy • Próximamente (Tu hora local)'}\n` +
          `🛡️ <b>Perfil de Riesgo:</b> ${pick.riskMode || 'Value Puro'}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━\n` +
          `🎯 <b>Selección:</b> <b>${pick.playerName}</b>\n` +
          `📈 <b>Cuota:</b> @<b>${Number(pick.odd).toFixed(2)}</b> (en <b>${pick.bookmaker || 'Pinnacle'}</b>)\n` +
          `📊 <b>Prob. Modelo Estadístico:</b> <b>${Number(pick.appProb).toFixed(1)}%</b>\n` +
          `⚡ <b>Ventaja (Edge):</b> <b>+${Number(pick.edge).toFixed(1)}%</b>\n` +
          `💰 <b>Stake 1/4 Kelly:</b> <b>+${Number(pick.kellyUnits).toFixed(1)} u.</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `⏰ <i>Evaluado automáticamente según tu perfil y horario programado.</i>`;

        try {
          const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text,
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            }),
          });

          // [FIX] SI TELEGRAM FALLA, NO SE GUARDA EN SHADOW Y SE LOGUEA EL MOTIVO
          if (!response.ok) {
            let errorBody = '';
            try {
              errorBody = (await response.text()).slice(0, 200);
            } catch {}
            console.error(
              `[Telegram] ❌ Mensaje NO entregado. Status=${response.status}. Body=${errorBody}. Saltando Modo Sombra.`
            );
            continue;
          }

          // [FIX] Extraer message_id de Telegram para trazabilidad del Modo Sombra
          let telegramMessageId: number | undefined;
          try {
            const respBody = await response.json();
            telegramMessageId = respBody?.result?.message_id;
          } catch {}

          notificationsSent++;
          newlyNotifiedIds.push(pick.matchId);
          console.log(`[Telegram] ✅ Enviado: ${pick.playerName} (msgId=${telegramMessageId ?? 'N/A'})`);

          // --- INICIO MODO SOMBRA: Registrar la apuesta simulada SOLO si Telegram respondió OK ---
          if (cloudProfile) {
              if (!cloudProfile.shadowBets) {
                  cloudProfile.shadowBets = [];
              }
              // Revisamos que no esté ya guardada para no duplicar
              const alreadyExists = cloudProfile.shadowBets.some((b: any) => b.matchId === pick.matchId);
              if (!alreadyExists) {
                  cloudProfile.shadowBets.push({
                      matchId: pick.matchId,
                      telegramMessageId: telegramMessageId,
                      playerName: pick.playerName,
                      opponentName: pick.opponentName,
                      odd: pick.odd,
                      kellyUnits: pick.kellyUnits,
                      date: nowIso,
                      status: 'pending',
                      profit: 0
                  });
                  // Guardamos solo las últimas 500 apuestas para no saturar
                  if (cloudProfile.shadowBets.length > 500) {
                      cloudProfile.shadowBets = cloudProfile.shadowBets.slice(-500);
                  }
              }
          }
          // --- FIN MODO SOMBRA ---
          
        } catch (e) {
          console.warn('[Telegram] Error sending cron alert:', e);
        }
      }
    }
  }

  // Guardar la memoria de partidos enviados en Upstash para no repetirlos
  if (newlyNotifiedIds.length > 0 && cloudProfile) {
      const mergedNotified = [...newlyNotifiedIds, ...(pushSettings.lastNotifiedMatchIds || [])].slice(0, 100);
      cloudProfile.pushSettings = { ...pushSettings, lastNotifiedMatchIds: mergedNotified };
      await saveProfileToUpstash(cloudProfile).catch(err => console.warn('Error guardando memoria en Upstash', err));
  }

  return {
    success: true,
    timestamp: nowIso,
    matchesScanned: rawMatches.length,
    subscribersCount: 1,
    apostarCount: globalApostarPicks.length,
    apostarPicks: globalApostarPicks,
    notificationsSent,
    requestsRemaining: remaining,
    requestsUsed: used,
    fromOddsCache: fromCache,
    message:
      globalApostarPicks.length > 0
        ? `✅ Escaneo completado: ${globalApostarPicks.length} partido(s) pre-partido en 🟢 APOSTAR enviados a tu Telegram.`
        : `Escaneo completado (${rawMatches.length} partidos pre-partido evaluados, ${externalEvents.length} eventos de odds disponibles). Ningún partido superó los filtros del perfil activo en este corte.`,
  };
}
