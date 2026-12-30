import webpush from 'web-push';
import fs from 'fs';
import path from 'path';
import {
  loadProfileFromUpstash,
  getAllUpstashProfiles,
  saveProfileToUpstash,
  isUpstashConfigured,
  normalizeSyncKey,
  getUpstashRedis,
} from './upstashService.js';
import { fetchUpcomingAndFinishedFromEspnDirect, getRealNowMs, updateRealClockFromClient } from './espnLiveService.js';
import { computeMatchPrediction, DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import {
  buildMatchOddsComparison,
  isBookmakerQuoteFresh,
  BOOKMAKER_DISPLAY_NAMES,
  DEFAULT_RISK_PROFILE_SETTINGS,
  DEFAULT_SEMAPHORE_THRESHOLDS,
  DEFAULT_BANKROLL,
  RiskProfileSettings,
  SemaphoreThresholds,
  BookmakerDetail,
} from './oddsService.js';
import { ModelWeights, TennisMatch, ShadowBet, FinishedMatchResult } from '../types/tennis.js';
import { computeBetProfit, computeClvPercent } from '../utils/betProfit.js';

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
  cooldownUntil?: number;
  errorStatus?: number | null;
  blockedReason?: string;
} = {
  timestamp: 0,
  events: [],
  remaining: null,
  used: null,
  cacheKey: '',
};

const CRON_ODDS_CACHE_TTL_MS = 30 * 60 * 1000;
const EMPTY_ODDS_CACHE_TTL_MS = 45 * 60 * 1000;
const ERROR_COOLDOWN_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_DAILY_AUTO_CREDITS = 24;
const MIN_RESERVE_CREDITS = 25;
const dailyAutoCreditsMemory: Record<string, number> = {};

function getKeyFingerprint(apiKey: string): string {
  let hash = 0;
  for (let i = 0; i < apiKey.length; i++) {
    hash = ((hash << 5) - hash + apiKey.charCodeAt(i)) | 0;
  }
  return `${apiKey.slice(0, 4)}_${Math.abs(hash).toString(36)}`;
}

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
  if (!lastName1 || !lastName2 || lastName1 !== lastName2) return false;
  if (tokens1.length >= 2 && tokens2.length >= 2 && tokens1[0][0] !== tokens2[0][0]) {
    return false;
  }
  return true;
}

export async function fetchOddsEventsWithQuotaProtection(
  customApiKey?: string,
  options?: { forceRefresh?: boolean; isAutomated?: boolean }
): Promise<{
  events: any[];
  remaining: number | null;
  used: number | null;
  fromCache: boolean;
  errorStatus?: number | null;
  blockedReason?: string;
}> {
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const apiKey = (customApiKey || env.ODDS_API_KEY || env.VITE_ODDS_API_KEY || '').trim();
  const now = Date.now();
  const forceRefresh = Boolean(options?.forceRefresh);
  const isAutomated = Boolean(options?.isAutomated);

  if (!apiKey) {
    return { events: [], remaining: null, used: null, fromCache: false };
  }

  const keyTag = getKeyFingerprint(apiKey);
  const redisCacheKey = `odds_api_cache_v2:${keyTag}`;
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  const dailyCreditsKey = `odds_daily_credits_v1:${todayUtc}:${keyTag}`;
  const redis = getUpstashRedis();

  let dailyUsedCredits = Number(dailyAutoCreditsMemory[dailyCreditsKey] || 0);

  // 1. Cooldown / L1 RAM cache & reserve check
  if (cronOddsCache.cacheKey === apiKey) {
    if (cronOddsCache.cooldownUntil && now < cronOddsCache.cooldownUntil) {
      return {
        events: cronOddsCache.events,
        remaining: cronOddsCache.remaining,
        used: cronOddsCache.used,
        fromCache: true,
        errorStatus: cronOddsCache.errorStatus ?? null,
        blockedReason: cronOddsCache.blockedReason || 'Cooldown activo tras error de API',
      };
    }
    if (
      isAutomated &&
      typeof cronOddsCache.remaining === 'number' &&
      cronOddsCache.remaining <= MIN_RESERVE_CREDITS
    ) {
      return {
        events: cronOddsCache.events,
        remaining: cronOddsCache.remaining,
        used: cronOddsCache.used,
        fromCache: true,
        blockedReason: `Reserva mínima protegida (${cronOddsCache.remaining} <= ${MIN_RESERVE_CREDITS} créditos).`,
      };
    }
    const ramTtl = cronOddsCache.events.length > 0 ? CRON_ODDS_CACHE_TTL_MS : EMPTY_ODDS_CACHE_TTL_MS;
    if ((!forceRefresh || isAutomated) && cronOddsCache.timestamp > 0 && now - cronOddsCache.timestamp < ramTtl) {
      return {
        events: cronOddsCache.events,
        remaining: cronOddsCache.remaining,
        used: cronOddsCache.used,
        fromCache: true,
      };
    }
  }

  // 2. Shared L2 Upstash Redis cache & daily/reserve quota guard
  if (redis) {
    try {
      const [remoteCached, remoteDaily] = await Promise.all([
        redis.get<any>(redisCacheKey).catch(() => null),
        redis.get<number>(dailyCreditsKey).catch(() => 0),
      ]);
      dailyUsedCredits = Number(remoteDaily || 0);

      if (remoteCached && typeof remoteCached === 'object') {
        if (remoteCached.cooldownUntil && now < Number(remoteCached.cooldownUntil)) {
          cronOddsCache = {
            timestamp: Number(remoteCached.timestamp || now),
            events: Array.isArray(remoteCached.events) ? remoteCached.events : [],
            remaining: remoteCached.remaining ?? null,
            used: remoteCached.used ?? null,
            cacheKey: apiKey,
            cooldownUntil: Number(remoteCached.cooldownUntil),
            errorStatus: remoteCached.errorStatus ?? null,
            blockedReason: remoteCached.blockedReason,
          };
          return {
            events: cronOddsCache.events,
            remaining: cronOddsCache.remaining,
            used: cronOddsCache.used,
            fromCache: true,
            errorStatus: cronOddsCache.errorStatus ?? null,
            blockedReason: cronOddsCache.blockedReason,
          };
        }

        const remoteEvents = Array.isArray(remoteCached.events) ? remoteCached.events : [];
        const remoteTtl = remoteEvents.length > 0 ? CRON_ODDS_CACHE_TTL_MS : EMPTY_ODDS_CACHE_TTL_MS;
        if ((!forceRefresh || isAutomated) && remoteCached.timestamp && now - Number(remoteCached.timestamp) < remoteTtl) {
          cronOddsCache = {
            timestamp: Number(remoteCached.timestamp),
            events: remoteEvents,
            remaining: remoteCached.remaining ?? null,
            used: remoteCached.used ?? null,
            cacheKey: apiKey,
          };
          return {
            events: remoteEvents,
            remaining: cronOddsCache.remaining,
            used: cronOddsCache.used,
            fromCache: true,
          };
        }

        if (
          isAutomated &&
          typeof remoteCached.remaining === 'number' &&
          remoteCached.remaining <= MIN_RESERVE_CREDITS
        ) {
          return {
            events: remoteEvents,
            remaining: remoteCached.remaining,
            used: remoteCached.used ?? null,
            fromCache: true,
            blockedReason: `Reserva mínima protegida (${remoteCached.remaining} <= ${MIN_RESERVE_CREDITS} créditos).`,
          };
        }
      }

      if (isAutomated && dailyUsedCredits >= MAX_DAILY_AUTO_CREDITS) {
        return {
          events: [],
          remaining: remoteCached?.remaining ?? cronOddsCache.remaining ?? null,
          used: remoteCached?.used ?? cronOddsCache.used ?? null,
          fromCache: true,
          blockedReason: `Límite diario automático alcanzado (${dailyUsedCredits}/${MAX_DAILY_AUTO_CREDITS} créditos).`,
        };
      }
    } catch (err) {
      console.warn('[Cron Odds] Error leyendo caché/cuota en Redis:', err);
    }
  } else if (isAutomated && dailyUsedCredits >= MAX_DAILY_AUTO_CREDITS) {
    return {
      events: cronOddsCache.cacheKey === apiKey ? cronOddsCache.events : [],
      remaining: cronOddsCache.cacheKey === apiKey ? cronOddsCache.remaining : null,
      used: cronOddsCache.cacheKey === apiKey ? cronOddsCache.used : null,
      fromCache: true,
      blockedReason: `Límite diario automático alcanzado (${dailyUsedCredits}/${MAX_DAILY_AUTO_CREDITS} créditos).`,
    };
  }

  const events: any[] = [];
  let remaining: number | null = null;
  let used: number | null = null;
  let errorStatus: number | null = null;
  let blockedReason: string | undefined;
  let fetchedFromOddsApi = false;
  let creditsSpentThisRun = 0;

  try {
    // 1. Obtener la lista de deportes activos para encontrar los torneos H2H de tenis (No consume cuota)
    const sportsRes = await fetch(`https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(apiKey)}`);
    const sr = sportsRes.headers.get('x-requests-remaining');
    const su = sportsRes.headers.get('x-requests-used');
    if (sr !== null && sr !== '') remaining = parseInt(sr, 10);
    if (su !== null && su !== '') used = parseInt(su, 10);

    if (!sportsRes.ok) {
      errorStatus = sportsRes.status;
      if (sportsRes.status === 401 || sportsRes.status === 402 || sportsRes.status === 429) {
        blockedReason =
          sportsRes.status === 401
            ? 'API Key inválida (HTTP 401).'
            : `Límite/cuota de The Odds API alcanzado (HTTP ${sportsRes.status}).`;
      }
    } else {
      fetchedFromOddsApi = true;
      const sportsData = await sportsRes.json();

      // Excluir mercados futuros/outrights (has_outrights) porque no tienen mercado h2h y gastan cuota inútilmente
      const activeTennisKeys = Array.isArray(sportsData)
        ? sportsData
            .filter((sport: any) => sport.group === 'Tennis' && sport.active && !sport.has_outrights)
            .map((sport: any) => sport.key)
        : [];

      if (activeTennisKeys.length > 0) {
        const estimatedCost = activeTennisKeys.length * 3;
        if (isAutomated && dailyUsedCredits + estimatedCost > MAX_DAILY_AUTO_CREDITS) {
          blockedReason = `Límite diario automático alcanzado (${dailyUsedCredits} + ${estimatedCost} > ${MAX_DAILY_AUTO_CREDITS}).`;
        } else {
          const fetchPromises = activeTennisKeys.map((key: string) =>
            fetch(
              `https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(
                apiKey
              )}&regions=eu,us,uk&markets=h2h`
            ).catch(() => null)
          );

          const results = await Promise.all(fetchPromises);

          for (const res of results) {
            if (!res) continue;
            const r = res.headers.get('x-requests-remaining');
            const u = res.headers.get('x-requests-used');
            if (r !== null && r !== '') remaining = parseInt(r, 10);
            if (u !== null && u !== '') used = parseInt(u, 10);

            if (res.ok) {
              creditsSpentThisRun += 3;
              const data = await res.json();
              if (Array.isArray(data)) {
                events.push(...data);
              }
            } else if (res.status === 401 || res.status === 402 || res.status === 429) {
              errorStatus = res.status;
              blockedReason =
                res.status === 401
                  ? 'API Key inválida (HTTP 401).'
                  : `Cuota agotada o límite de frecuencia (HTTP ${res.status}).`;
              break;
            }
          }
        }
      }
    }

    const cooldownUntil =
      errorStatus === 401 || errorStatus === 402 || errorStatus === 429
        ? now + ERROR_COOLDOWN_TTL_MS
        : undefined;

    if (fetchedFromOddsApi || cooldownUntil) {
      if (creditsSpentThisRun > 0) {
        dailyAutoCreditsMemory[dailyCreditsKey] = (dailyAutoCreditsMemory[dailyCreditsKey] || 0) + creditsSpentThisRun;
      }

      cronOddsCache = {
        timestamp: now,
        events,
        remaining,
        used,
        cacheKey: apiKey,
        cooldownUntil,
        errorStatus,
        blockedReason,
      };

      if (redis) {
        const ttlSeconds = cooldownUntil
          ? Math.ceil(ERROR_COOLDOWN_TTL_MS / 1000)
          : events.length > 0
          ? Math.ceil(CRON_ODDS_CACHE_TTL_MS / 1000)
          : Math.ceil(EMPTY_ODDS_CACHE_TTL_MS / 1000);

        await Promise.all([
          redis
            .set(
              redisCacheKey,
              {
                timestamp: now,
                events,
                remaining,
                used,
                cooldownUntil: cooldownUntil ?? null,
                errorStatus,
                blockedReason: blockedReason ?? null,
              },
              { ex: ttlSeconds }
            )
            .catch(() => {}),
          creditsSpentThisRun > 0
            ? redis
                .incrby(dailyCreditsKey, creditsSpentThisRun)
                .then(() => redis.expire(dailyCreditsKey, 48 * 3600))
                .catch(() => {})
            : Promise.resolve(),
        ]);
      }
    }
  } catch (err) {
    console.warn('[Cron Odds] Error consultando The Odds API:', err);
  }

  return { events, remaining, used, fromCache: false, errorStatus, blockedReason };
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
  pinnacleFairOdd?: number;
  pinnacleFairProb?: number;
  hasPinnacleBenchmark?: boolean;
  oddsSource?: string;
  dataQuality?: 'verified' | 'partial' | 'estimated';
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

function escapeTelegramHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function sendTelegramHtmlMessage(
  token: string,
  chatId: string,
  text: string
): Promise<boolean> {
  if (!token || !chatId) return false;
  try {
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!tgRes.ok) {
      const errBody = await tgRes.text().catch(() => '');
      console.warn(`[Telegram] HTTP ${tgRes.status}: ${errBody.slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.warn('[Telegram] Error sending message:', e);
    return false;
  }
}

export async function runCronCheckOddsAndNotify(options?: {
  forceResendAlreadyNotified?: boolean;
  checkScheduleWindow?: boolean;
  isAutomated?: boolean;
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
  telegramStatusSent?: boolean;
  requestsRemaining: number | null;
  requestsUsed: number | null;
  fromOddsCache: boolean;
  message: string;
}> {
  if (options?.clientNowMs) {
    updateRealClockFromClient(options.clientNowMs);
  }

  const cloudProfile = await loadActiveUserScheduleAndProfile();
  const cloudPush = cloudProfile?.pushSettings || {};
  const overridePush = options?.overridePushSettings || {};
  const pushSettings = {
    ...cloudPush,
    ...overridePush,
    lastExecutedSlots: {
      ...(overridePush.lastExecutedSlots || {}),
      ...(cloudPush.lastExecutedSlots || {}),
    },
    lastNotifiedMatchIds: Array.from(
      new Set([
        ...(cloudPush.lastNotifiedMatchIds || []),
        ...(overridePush.lastNotifiedMatchIds || []),
      ])
    ).slice(0, 100),
  };

  let effectiveNowMs = options?.clientNowMs || getRealNowMs();
  if (
    !options?.clientNowMs &&
    pushSettings.clientUpdatedAtMs &&
    pushSettings.serverSavedAtMs
  ) {
    const offset = Number(pushSettings.clientUpdatedAtMs) - Number(pushSettings.serverSavedAtMs);
    if (!isNaN(offset)) {
      effectiveNowMs = Date.now() + offset;
      updateRealClockFromClient(effectiveNowMs);
    }
  }

  const nowIso = new Date(effectiveNowMs).toISOString();
  let matchedSlot: string | undefined = undefined;
  let matchedSlotToken: string | undefined = undefined;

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
      cloudPush.clientUpdatedAtMs ||
        cloudPush.scheduleUpdatedAt ||
        pushSettings.clientUpdatedAtMs ||
        pushSettings.scheduleUpdatedAt ||
        'v1'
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
        matchedSlotToken = slotToken;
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

  // --- PRE-CHEQUEO GRATUITO EN ESPN ANTES DE GASTAR CRÉDITOS DE THE ODDS API ---
  const { matches: allRawMatches, finishedResults } = await fetchUpcomingAndFinishedFromEspnDirect();

  const settlePendingShadowBets = (
    bets: ShadowBet[],
    finishedList: FinishedMatchResult[]
  ): { settledBets: ShadowBet[]; settledCount: number } => {
    if (!bets || bets.length === 0 || !finishedList || finishedList.length === 0) {
      return { settledBets: bets || [], settledCount: 0 };
    }
    let settledCount = 0;
    const settledBets = bets.map((bet) => {
      if (bet.status !== 'pending') return bet;
      const found = finishedList.find((f) => {
        if (f.matchId && f.matchId === bet.matchId) return true;
        return (
          (nameMatches(f.p1Name, bet.playerName) && nameMatches(f.p2Name, bet.opponentName)) ||
          (nameMatches(f.p1Name, bet.opponentName) && nameMatches(f.p2Name, bet.playerName))
        );
      });
      if (!found) return bet;

      if (found.isRetired) {
        settledCount++;
        return {
          ...bet,
          status: 'void' as const,
          profit: computeBetProfit(bet, 'void'),
        };
      }

      const pWon = nameMatches(found.winnerName, bet.playerName);
      const oWon = nameMatches(found.winnerName, bet.opponentName);
      if (pWon === oWon) return bet;

      const nextStatus: 'won' | 'lost' = pWon ? 'won' : 'lost';
      settledCount++;
      return {
        ...bet,
        status: nextStatus,
        profit: computeBetProfit(bet, nextStatus),
      };
    });
    return { settledBets, settledCount };
  };

  let settledShadowCount = 0;

  // --- FIX 1: ELIMINAR PARTIDOS DUPLICADOS Y FINALIZADOS IGUAL QUE EN LA APP (PERMITIENDO EN VIVO SI ESTÁN EN VERDE) ---
  const cleanCronMatches = (list: TennisMatch[]): TennisMatch[] => {
    const seenMatchups = new Set<string>();
    const seenPlayers = new Set<string>();
    const out: TennisMatch[] = [];

    for (const m of list) {
      if (!m || !m.player1 || !m.player2) continue;
      if (m.status === 'finished') continue;

      const n1 = (m.player1.name || '').trim();
      const n2 = (m.player2.name || '').trim();
      if (!n1 || !n2) continue;

      const norm1 = n1.toLowerCase().replace(/[^a-z0-9]/g, '');
      const norm2 = n2.toLowerCase().replace(/[^a-z0-9]/g, '');

      if (
        (norm1.includes('goffin') && norm2.includes('zverev')) ||
        (norm2.includes('goffin') && norm1.includes('zverev')) ||
        (norm1.includes('shelton') && (norm2.includes('baena') || norm2.includes('carball'))) ||
        (norm2.includes('shelton') && (norm1.includes('baena') || norm1.includes('carball'))) ||
        (norm1.includes('shelton') && norm2.includes('altmaier')) ||
        (norm2.includes('shelton') && norm1.includes('altmaier')) ||
        (norm1.includes('shelton') && norm2.includes('gea')) ||
        (norm2.includes('shelton') && norm1.includes('gea')) ||
        (norm1.includes('bublik') && norm2.includes('zverev')) ||
        (norm2.includes('bublik') && norm1.includes('zverev')) ||
        m.id === 'match-atp-04' ||
        m.id === 'match-atp-08' ||
        m.id === 'espn-184920' ||
        m.id === 'espn-184943' ||
        m.id === 'espn-184959'
      ) {
        continue;
      }

      const matchupKey = [norm1, norm2].sort().join('_vs_');
      if (seenMatchups.has(matchupKey)) continue;
      if (seenPlayers.has(norm1) || seenPlayers.has(norm2)) continue;

      seenPlayers.add(norm1);
      seenPlayers.add(norm2);
      seenMatchups.add(matchupKey);
      out.push(m);
    }
    return out;
  };

  const pruneFinishedActiveGreenPicks = (): boolean => {
    if (!cloudProfile?.activeGreenPicksSnapshot?.length || finishedResults.length === 0) {
      return false;
    }
    const before = cloudProfile.activeGreenPicksSnapshot.length;
    cloudProfile.activeGreenPicksSnapshot = cloudProfile.activeGreenPicksSnapshot.filter((pick: any) => {
      const finished = finishedResults.some((f) => {
        if (f.matchId && f.matchId === pick.matchId) return true;
        return (
          (nameMatches(f.p1Name, pick.playerName) && nameMatches(f.p2Name, pick.opponentName)) ||
          (nameMatches(f.p1Name, pick.opponentName) && nameMatches(f.p2Name, pick.playerName))
        );
      });
      return !finished;
    });
    if (cloudProfile.activeGreenPicksSnapshot.length !== before) {
      cloudProfile.activeActionableMatchesCount = rawMatches.length;
      return true;
    }
    return false;
  };

  const telegramToken =
    (process.env.TELEGRAM_BOT_TOKEN || '').trim() || '8736180052:AAGqIjWCs2stWwZK3BO__Xv3wrOUZwLsbgI';
  const telegramChatId = (process.env.TELEGRAM_CHAT_ID || '').trim() || '5768108940';

  const rawMatches = cleanCronMatches(allRawMatches);
  if (rawMatches.length === 0) {
    let profileDirty = pruneFinishedActiveGreenPicks();
    if (cloudProfile?.shadowBets && cloudProfile.shadowBets.length > 0 && finishedResults.length > 0) {
      const resSettle = settlePendingShadowBets(cloudProfile.shadowBets, finishedResults);
      cloudProfile.shadowBets = resSettle.settledBets;
      settledShadowCount += resSettle.settledCount;
    }
    const emptyEspnText =
      `🎾<b> TENIS</b>\n` +
      `• Partidos pre-partido evaluados: <b>0</b>\n` +
      `• Resultado: Sin partidos próximos en ESPN en este corte (0 créditos de API usados).`;
    const telegramStatusSent = await sendTelegramHtmlMessage(
      telegramToken,
      telegramChatId,
      emptyEspnText
    );
    if (matchedSlot && matchedSlotToken && telegramStatusSent) {
      try {
        const mergedProfile = {
          ...(cloudProfile || { syncKey: 'd.fabitto@gmail.com' }),
          pushSettings,
        };
        await markScheduleSlotExecuted(mergedProfile, matchedSlot, matchedSlotToken);
      } catch (err) {
        console.warn('[Cron Schedule] Error marcando slot ejecutado:', err);
      }
    } else if ((settledShadowCount > 0 || profileDirty) && cloudProfile) {
      await saveProfileToUpstash(cloudProfile).catch((err) =>
        console.warn('Error guardando liquidación de shadowBets en Upstash', err)
      );
    }
    return {
      success: true,
      matchedSlot,
      timestamp: nowIso,
      matchesScanned: 0,
      subscribersCount: 1,
      apostarCount: 0,
      apostarPicks: [],
      notificationsSent: 0,
      telegramStatusSent,
      requestsRemaining: null,
      requestsUsed: null,
      fromOddsCache: true,
      message: 'Sin partidos próximos en ESPN hoy. 0 créditos de The Odds API consumidos.',
    };
  }

  const firstUserApiKey =
    cloudProfile?.oddsApiKey || subscriptions.find((s) => s.oddsApiKey)?.oddsApiKey;
  const activeOddsKey = options?.overrideApiKey || firstUserApiKey;
  const { events: externalEvents, remaining, used, fromCache, errorStatus, blockedReason } =
    await fetchOddsEventsWithQuotaProtection(activeOddsKey, {
      isAutomated: Boolean(options?.isAutomated || options?.checkScheduleWindow),
    });
  const oddsNetworkFailed =
    Boolean(activeOddsKey && String(activeOddsKey).trim()) &&
    !fromCache &&
    externalEvents.length === 0 &&
    remaining === null &&
    used === null &&
    !blockedReason &&
    !errorStatus;

  if (blockedReason && externalEvents.length === 0) {
    const prunedGreen = pruneFinishedActiveGreenPicks();
    if (cloudProfile?.shadowBets && cloudProfile.shadowBets.length > 0 && finishedResults.length > 0) {
      const resSettle = settlePendingShadowBets(cloudProfile.shadowBets, finishedResults);
      cloudProfile.shadowBets = resSettle.settledBets;
      settledShadowCount += resSettle.settledCount;
    }
    const pausedText =
      `🎾<b> TENIS</b>\n` +
      `• Partidos pre-partido evaluados: <b>${rawMatches.length}</b>\n` +
      `• Resultado: Sin cuotas reales disponibles (${escapeTelegramHtml(blockedReason)}). No se detectaron apuestas válidas.`;
    const telegramStatusSent = await sendTelegramHtmlMessage(
      telegramToken,
      telegramChatId,
      pausedText
    );
    if (matchedSlot && matchedSlotToken && telegramStatusSent) {
      try {
        const mergedProfile = {
          ...(cloudProfile || { syncKey: 'd.fabitto@gmail.com' }),
          pushSettings,
        };
        await markScheduleSlotExecuted(mergedProfile, matchedSlot, matchedSlotToken);
      } catch (err) {
        console.warn('[Cron Schedule] Error marcando slot ejecutado:', err);
      }
    } else if ((settledShadowCount > 0 || prunedGreen) && cloudProfile) {
      await saveProfileToUpstash(cloudProfile).catch((err) =>
        console.warn('Error guardando liquidación de shadowBets en Upstash', err)
      );
    }
    return {
      success: true,
      skippedBySchedule: false,
      matchedSlot,
      timestamp: nowIso,
      matchesScanned: rawMatches.length,
      subscribersCount: 1,
      apostarCount: 0,
      apostarPicks: [],
      notificationsSent: 0,
      telegramStatusSent,
      requestsRemaining: remaining,
      requestsUsed: used,
      fromOddsCache: fromCache,
      message: `Revisión pausada por protección de cuota: ${blockedReason}`,
    };
  }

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

    const evaluatedMatches = rawMatches
      .map((rawMatch) => ({
        ...rawMatch,
        aiPrediction: computeMatchPrediction(rawMatch, userWeights),
      }))
      .sort((a, b) => b.aiPrediction.winProbability - a.aiPrediction.winProbability);

    for (const match of evaluatedMatches) {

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
          if (!isBookmakerQuoteFresh(market.last_update || b.last_update, effectiveNowMs)) continue;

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

      const comparison = buildMatchOddsComparison(
        match,
        availableBookmakers,
        availableBookmakers.length > 0,
        availableBookmakers.length > 0 ? 'The Odds API' : 'Consenso Multicasa',
        userBankroll,
        { remaining, used },
        userRisk,
        userSemaphore,
        undefined,
        availableBookmakers.length > 0 ? 'the_odds_api' : 'model_approx',
        cloudProfile?.shadowBets
      );

      const userTz = pushSettings.userTimeZone || 'America/Bogota';
      const baseTime = formatMatchTimeForApp(
        match.isoDate,
        match.scheduledTime || 'Hoy',
        userTz,
        effectiveNowMs
      );
      const matchTime = match.status === 'live' ? `🔴 EN DIRECTO • ${baseTime}` : baseTime;

      const hasRealPin = comparison.pinnacleBenchmark?.hasPinnacle === true;
      const effectiveDataQuality = match.aiPrediction?.dataQuality || match.dataQuality;

      // Capture latest pre-match Pinnacle line as closing snapshot for pending ShadowBets (0 extra API credits)
      if (hasRealPin && match.status === 'scheduled' && cloudProfile?.shadowBets?.length) {
        const pendingIdx = cloudProfile.shadowBets.findIndex(
          (b: ShadowBet) => b.matchId === match.id && b.status === 'pending'
        );
        if (pendingIdx >= 0) {
          const pendingBet = cloudProfile.shadowBets[pendingIdx] as ShadowBet;
          const isBetOnP1 = nameMatches(pendingBet.playerName, p1Name);
          const closingFairOdd = isBetOnP1
            ? comparison.pinnacleBenchmark.fairOddP1
            : comparison.pinnacleBenchmark.fairOddP2;
          const closingFairProb = isBetOnP1
            ? comparison.pinnacleBenchmark.fairProbP1
            : comparison.pinnacleBenchmark.fairProbP2;
          const clv = computeClvPercent(pendingBet.odd, closingFairOdd);
          if (clv !== null) {
            cloudProfile.shadowBets[pendingIdx] = {
              ...pendingBet,
              pinnacleClosingOdd: closingFairOdd,
              pinnacleClosingProb: Math.round(closingFairProb * 10) / 10,
              pinnacleClosingUpdatedAt: nowIso,
              clvPercent: clv,
            };
            clvUpdatedCount++;
          }
        }
      }

      [
        { opt: comparison.bestOptionP1, isP1: true },
        { opt: comparison.bestOptionP2, isP1: false },
      ].forEach(({ opt, isP1 }) => {
        const isRealPick = opt && opt.status === 'APOSTAR' && opt.satisfiesActiveProfile !== false;
        const isShadowPick = opt && opt.isShadowCandidate === true;
        if (opt && (isRealPick || isShadowPick) && opt.appProb >= 50) {
          const realPinFairOdd = hasRealPin
            ? (isP1 ? comparison.pinnacleBenchmark.fairOddP1 : comparison.pinnacleBenchmark.fairOddP2)
            : undefined;
          const realPinFairProb = hasRealPin
            ? (isP1 ? comparison.pinnacleBenchmark.fairProbP1 : comparison.pinnacleBenchmark.fairProbP2)
            : undefined;
          picks.push({
            matchId: match.id,
            tournament: match.tournament,
            matchTime,
            playerName: opt.playerName,
            opponentName: opt.opponentName,
            bookmaker: opt.bookmaker,
            odd: opt.odd,
            appProb: opt.appProb,
            edge: opt.edge,
            kellyUnits: isRealPick ? opt.kellyStakeUnits : (opt.shadowKellyStakeUnits ?? 0),
            kellyPercent: isRealPick ? opt.kellyStakePercent : (opt.shadowKellyStakePercent ?? 0),
            isDoubleSignal: opt.isDoubleSignal,
            riskMode: userRisk.activeMode === 'favoritos_seguros' ? 'Favoritos Seguros' : 'Value Puro',
            pinnacleFairOdd: realPinFairOdd,
            pinnacleFairProb: realPinFairProb,
            hasPinnacleBenchmark: hasRealPin,
            oddsSource: comparison.oddsSource,
            dataQuality: effectiveDataQuality,
          });
        }
      });
    }

    return picks.sort((a, b) => b.edge - a.edge);
  };

  let clvUpdatedCount = 0;

  // Recalcular siempre con datos frescos de ESPN/Odds sobre todos los circuitos (ignora snapshot filtrado de UI)
  let globalApostarPicks: ApostarPickSummary[] = evaluateMatchesForUser(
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

  const totalGreenBeforeFilter = globalApostarPicks.length;

  // --- FIX 3: MEMORIA ESTRICTA (Evita enviar lo mismo si el cron corre de nuevo) ---
  const previouslyNotified = new Set<string>(pushSettings.lastNotifiedMatchIds || []);

  // SIEMPRE filtramos los ya enviados, sin importar si es forzado o no.
  globalApostarPicks = globalApostarPicks.filter((p) => !previouslyNotified.has(p.matchId));

  let notificationsSent = 0;
  let telegramStatusSent = false;
  let telegramNetworkError = false;
  const newlyNotifiedIds: string[] = [];

  if (telegramToken && telegramChatId) {
    if (globalApostarPicks.length > 0) {
      for (const pick of globalApostarPicks) {
        const text =
          `🟢 <b>[MODO SOMBRA] Oportunidad detectada:</b>\n<i>TENIS</i>\n\n` +
          `🎾 <b>Partido:</b> ${escapeTelegramHtml(pick.playerName)} vs ${escapeTelegramHtml(pick.opponentName)}\n` +
          `🏆 <b>Torneo:</b> ${escapeTelegramHtml(pick.tournament || 'ATP / WTA Tour')}\n` +
          `🕒 <b>Hora:</b> ${escapeTelegramHtml(pick.matchTime || 'Hoy • Próximamente (Tu hora local)')}\n` +
          `🛡️ <b>Perfil de Riesgo:</b> ${escapeTelegramHtml(pick.riskMode || 'Value Puro')}\n\n` +
          `━━━━━━━━━━━━━━━━━━━━━\n` +
          `🎯 <b>Selección:</b> <b>${escapeTelegramHtml(pick.playerName)}</b>\n` +
          `📈 <b>Cuota:</b> @<b>${Number(pick.odd).toFixed(2)}</b> (en <b>${escapeTelegramHtml(pick.bookmaker || 'Pinnacle')}</b>)\n` +
          `📊 <b>Prob. Modelo Estadístico:</b> <b>${Number(pick.appProb).toFixed(1)}%</b>\n` +
          `⚡ <b>Ventaja (Edge):</b> <b>+${Number(pick.edge).toFixed(1)}%</b>\n` +
          `💰 <b>Stake 1/4 Kelly (simulado):</b> <b>+${Number(pick.kellyUnits).toFixed(1)} u.</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━━\n\n` +
          `⚠️ <i>Registro automático en Modo Sombra para validación estadística (no dinero real).</i>`;

        const sent = await sendTelegramHtmlMessage(telegramToken, telegramChatId, text);
        if (!sent) {
          telegramNetworkError = true;
          continue;
        }
        notificationsSent++;
        newlyNotifiedIds.push(pick.matchId);

        // --- INICIO MODO SOMBRA: Registrar la apuesta simulada ---
        if (cloudProfile) {
          if (!cloudProfile.shadowBets) {
            cloudProfile.shadowBets = [];
          }
          const alreadyExists = cloudProfile.shadowBets.some((b: ShadowBet) => b.matchId === pick.matchId);
          if (!alreadyExists) {
            cloudProfile.shadowBets.push({
              matchId: pick.matchId,
              playerName: pick.playerName,
              opponentName: pick.opponentName,
              odd: pick.odd,
              kellyUnits: pick.kellyUnits,
              date: nowIso,
              status: 'pending',
              profit: 0,
              modelProb: pick.appProb,
              pinnacleFairOdd: pick.pinnacleFairOdd,
              pinnacleFairProb: pick.pinnacleFairProb,
              hasPinnacleBenchmark: pick.hasPinnacleBenchmark === true,
              edge: pick.edge,
              bookmaker: pick.bookmaker,
              oddsSource: pick.oddsSource,
              dataQuality: pick.dataQuality,
              isShadow: true,
            });
            if (cloudProfile.shadowBets.length > 500) {
              cloudProfile.shadowBets = cloudProfile.shadowBets.slice(-500);
            }
          }
        }
        // --- FIN MODO SOMBRA ---
      }
    } else {
      const activeModeName =
        referenceRisk.activeMode === 'favoritos_seguros' ? 'Favoritos Seguros' : 'Value Puro';
      const hasConfiguredOddsKey = Boolean(
        (activeOddsKey || process.env.ODDS_API_KEY || process.env.VITE_ODDS_API_KEY || '').trim()
      );
      const emptyReason =
        totalGreenBeforeFilter > 0
          ? `Se detectaron ${totalGreenBeforeFilter} en 🟢 APOSTAR, pero ya te habían sido enviados anteriormente.`
          : !hasConfiguredOddsKey
          ? `Sin API Key de cuotas reales configurada en este entorno. Ningún partido en 🟢 APOSTAR.`
          : externalEvents.length === 0
          ? `Sin cuotas reales activas en The Odds API en este corte. Ningún partido en 🟢 APOSTAR.`
          : `Ningún partido nuevo en 🟢 APOSTAR en este corte (Perfil: ${activeModeName}).`;

      const summaryText =
        `🎾<b> TENIS</b>\n` +
        `• Partidos pre-partido evaluados: <b>${rawMatches.length}</b>\n` +
        `• Resultado: ${emptyReason}`;

      const sent = await sendTelegramHtmlMessage(telegramToken, telegramChatId, summaryText);
      if (sent) {
        telegramStatusSent = true;
      } else {
        telegramNetworkError = true;
      }
    }
  }

  // Liquidar shadowBets pendientes cuyo partido ya terminó en ESPN y limpiar snapshot de picks finalizados
  const prunedGreen = pruneFinishedActiveGreenPicks();
  if (cloudProfile?.shadowBets && cloudProfile.shadowBets.length > 0 && finishedResults.length > 0) {
    const resSettle = settlePendingShadowBets(cloudProfile.shadowBets, finishedResults);
    cloudProfile.shadowBets = resSettle.settledBets;
    settledShadowCount += resSettle.settledCount;
  }

  // Marcar franja horaria ejecutada solo si ESPN + Odds + Telegram completaron sin error de red
  if (matchedSlot && matchedSlotToken && !oddsNetworkFailed && !telegramNetworkError) {
    pushSettings.lastExecutedSlots = {
      ...(pushSettings.lastExecutedSlots || {}),
      [matchedSlot]: matchedSlotToken,
    };
    try {
      const mergedProfile = {
        ...(cloudProfile || { syncKey: 'd.fabitto@gmail.com' }),
        pushSettings,
      };
      await markScheduleSlotExecuted(mergedProfile, matchedSlot, matchedSlotToken);
    } catch (err) {
      console.warn('[Cron Schedule] Error marcando slot ejecutado:', err);
    }
  }

  // Guardar la memoria de partidos enviados y shadowBets (incl. liquidaciones y snapshots CLV) en Upstash
  if ((newlyNotifiedIds.length > 0 || settledShadowCount > 0 || prunedGreen || clvUpdatedCount > 0) && cloudProfile) {
    if (newlyNotifiedIds.length > 0) {
      const mergedNotified = Array.from(
        new Set([...newlyNotifiedIds, ...(pushSettings.lastNotifiedMatchIds || [])])
      ).slice(0, 100);
      cloudProfile.pushSettings = {
        ...pushSettings,
        lastNotifiedMatchIds: mergedNotified,
      };
    } else {
      cloudProfile.pushSettings = {
        ...(cloudProfile.pushSettings || {}),
        lastExecutedSlots: pushSettings.lastExecutedSlots,
      };
    }
    await saveProfileToUpstash(cloudProfile).catch(err => console.warn('Error guardando memoria en Upstash', err));
  }

  return {
    success: true,
    matchedSlot,
    timestamp: nowIso,
    matchesScanned: rawMatches.length,
    subscribersCount: 1,
    apostarCount: globalApostarPicks.length,
    apostarPicks: globalApostarPicks,
    notificationsSent,
    telegramStatusSent,
    requestsRemaining: remaining,
    requestsUsed: used,
    fromOddsCache: fromCache,
    message:
      globalApostarPicks.length > 0
        ? `✅ Escaneo completado: ${globalApostarPicks.length} partido(s) pre-partido en 🟢 APOSTAR enviados a tu Telegram.`
        : `Escaneo completado (${rawMatches.length} partidos pre-partido evaluados). Ningún partido superó los filtros del perfil activo en este corte.`,
  };
}
