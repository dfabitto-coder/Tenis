import webpush from 'web-push';
import fs from 'fs';
import path from 'path';
import { getAdminFirestore, isFirebaseConfigured, syncKeyToDocId, loadProfileFromFirebase } from './firebaseAdminService.js';
import { fetchUpcomingMatchesFromEspnDirect } from './espnLiveService.js';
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
import { ModelWeights } from '../types/tennis.js';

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

  if (isFirebaseConfigured()) {
    // Non-blocking Firestore save so HTTP response returns in <30ms without stalling
    (async () => {
      try {
        const db = getAdminFirestore();
        const docRef = db.collection('push_subscriptions').doc(subId);
        await docRef.set(record, { merge: true });

        if (record.syncKey) {
          const profileDocId = syncKeyToDocId(record.syncKey);
          await db.collection('user_sync_profiles').doc(profileDocId).set(
            {
              syncKey: record.syncKey,
              pushSubscription: {
                endpoint: record.endpoint,
                keys: record.keys,
                updatedAt: now,
              },
              riskSettings: record.riskSettings,
              semaphoreThresholds: record.semaphoreThresholds,
              oddsApiKey: record.oddsApiKey || undefined,
              updatedAt: now,
            },
            { merge: true }
          );
        }
      } catch (err) {
        console.warn('[WebPush] Background Firestore sync warning:', err);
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

  if (isFirebaseConfigured()) {
    try {
      const db = getAdminFirestore();
      const snap = await db.collection('push_subscriptions').get();
      snap.forEach((docSnap: any) => {
        const data = docSnap.data() as StoredPushSubscription;
        if (data && data.endpoint && data.keys?.p256dh && data.keys?.auth) {
          map.set(docSnap.id, { ...data, id: docSnap.id });
        }
      });

      // Also check user_sync_profiles in case a profile has a pushSubscription saved directly
      const profilesSnap = await db.collection('user_sync_profiles').get();
      profilesSnap.forEach((docSnap: any) => {
        const data = docSnap.data();
        if (data?.pushSubscription?.endpoint && data?.pushSubscription?.keys?.p256dh) {
          const subId = endpointToSubId(data.pushSubscription.endpoint);
          const existing = map.get(subId);
          map.set(subId, {
            id: subId,
            endpoint: data.pushSubscription.endpoint,
            keys: data.pushSubscription.keys,
            syncKey: data.syncKey || existing?.syncKey || '',
            riskSettings: data.riskSettings || existing?.riskSettings || DEFAULT_RISK_PROFILE_SETTINGS,
            semaphoreThresholds: data.semaphoreThresholds || existing?.semaphoreThresholds || DEFAULT_SEMAPHORE_THRESHOLDS,
            bankroll: typeof data.bankroll === 'number' ? data.bankroll : (existing?.bankroll ?? DEFAULT_BANKROLL),
            oddsApiKey: data.oddsApiKey || existing?.oddsApiKey || '',
            weights: data.weights || existing?.weights || DEFAULT_MODEL_WEIGHTS,
            notifiedMatchIds: existing?.notifiedMatchIds || data.notifiedMatchIds || [],
            createdAt: existing?.createdAt || data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
          });
        }
      });
    } catch (err) {
      console.warn('[WebPush] Error leyendo suscripciones de Firestore:', err);
    }
  }

  return Array.from(map.values());
}

async function removeExpiredSubscription(subId: string) {
  const localSubs = loadLocalSubscriptions();
  delete localSubs[subId];
  saveLocalSubscriptions(localSubs);
  if (isFirebaseConfigured()) {
    try {
      const db = getAdminFirestore();
      await db.collection('push_subscriptions').doc(subId).delete();
    } catch {}
  }
}

async function updateSubscriptionNotifiedMatches(subId: string, notifiedMatchIds: string[]) {
  const trimmed = Array.from(new Set(notifiedMatchIds)).slice(-150);
  const localSubs = loadLocalSubscriptions();
  if (localSubs[subId]) {
    localSubs[subId].notifiedMatchIds = trimmed;
    localSubs[subId].updatedAt = new Date().toISOString();
    saveLocalSubscriptions(localSubs);
  }
  if (isFirebaseConfigured()) {
    try {
      const db = getAdminFirestore();
      await db.collection('push_subscriptions').doc(subId).set(
        {
          notifiedMatchIds: trimmed,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {}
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
        TTL: 60 * 60 * 12, // 12 hours TTL so offline phones receive it as soon as they reconnect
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

// Shared cache for The Odds API during cron/manual checks (25 min TTL to strictly protect 500 req/month)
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
    const [atpRes, wtaRes] = await Promise.all([
      fetch(
        `https://api.the-odds-api.com/v4/sports/tennis_atp/odds/?apiKey=${encodeURIComponent(
          apiKey
        )}&regions=eu,us,uk&markets=h2h`
      ).catch(() => null),
      fetch(
        `https://api.the-odds-api.com/v4/sports/tennis_wta/odds/?apiKey=${encodeURIComponent(
          apiKey
        )}&regions=eu,us,uk&markets=h2h`
      ).catch(() => null),
    ]);

    if (atpRes && atpRes.ok) {
      const r = atpRes.headers.get('x-requests-remaining');
      const u = atpRes.headers.get('x-requests-used');
      if (r) remaining = parseInt(r, 10);
      if (u) used = parseInt(u, 10);
      const atpData = await atpRes.json();
      if (Array.isArray(atpData)) events.push(...atpData);
    }

    if (wtaRes && wtaRes.ok) {
      const r = wtaRes.headers.get('x-requests-remaining');
      const u = wtaRes.headers.get('x-requests-used');
      if (r) remaining = parseInt(r, 10);
      if (u) used = parseInt(u, 10);
      const wtaData = await wtaRes.json();
      if (Array.isArray(wtaData)) events.push(...wtaData);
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

async function loadActiveUserScheduleAndProfile(): Promise<any | null> {
  if (!isFirebaseConfigured()) return null;
  try {
    const primary = await loadProfileFromFirebase('d.fabitto@gmail.com');
    if (primary) return primary;

    const db = getAdminFirestore();
    const snap = await db.collection('user_sync_profiles').limit(5).get();
    if (!snap.empty) {
      let latest: any = null;
      snap.forEach((doc: any) => {
        const d = doc.data();
        if (!latest || (d.updatedAt && d.updatedAt > (latest.updatedAt || ''))) {
          latest = d;
        }
      });
      return latest;
    }
  } catch (e) {
    console.warn('[Cron] Error loading cloud profile from Firestore:', e);
  }
  return null;
}

export async function runCronCheckOddsAndNotify(options?: {
  forceResendAlreadyNotified?: boolean;
  checkScheduleWindow?: boolean;
  targetEndpoint?: string;
  overrideRiskSettings?: RiskProfileSettings;
  overrideSemaphoreThresholds?: SemaphoreThresholds;
  overrideApiKey?: string;
}): Promise<{
  success: boolean;
  skippedBySchedule?: boolean;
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
  const nowIso = new Date().toISOString();

  // 1. Load active user profile and schedule from Firebase Firestore
  const cloudProfile = await loadActiveUserScheduleAndProfile();
  const pushSettings = cloudProfile?.pushSettings || {};

  // 2. If invoked by automated hourly tick, verify if current hour matches user's chosen schedule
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
        message: 'Alertas automáticas desactivadas por el usuario en la configuración.',
      };
    }

    const freq = Number(pushSettings.checkFrequency || 3);
    const rawHours: string[] =
      Array.isArray(pushSettings.checkHours) && pushSettings.checkHours.length > 0
        ? pushSettings.checkHours
        : ['10:00', '16:00', '22:00'];
    const activeHours = rawHours.slice(0, freq);
    const userTz = pushSettings.userTimeZone || 'America/Bogota';

    let currentHourInUserTz = new Date().getUTCHours();
    try {
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: userTz,
        hour: '2-digit',
        hour12: false,
      });
      const parts = formatter.formatToParts(new Date());
      const hourPart = parts.find((p) => p.type === 'hour')?.value;
      if (hourPart !== undefined) {
        currentHourInUserTz = parseInt(hourPart, 10) % 24;
      }
    } catch {}

    const matchesScheduledHour = activeHours.some((hStr) => {
      const parsedH = parseInt(String(hStr).split(':')[0], 10);
      return !isNaN(parsedH) && parsedH === currentHourInUserTz;
    });

    if (!matchesScheduledHour) {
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
        message: `Hora actual (${String(currentHourInUserTz).padStart(2, '0')}:00 en ${userTz}) fuera de tus ${freq} horarios programados (${activeHours.join(', ')}). Cero peticiones de API consumidas.`,
      };
    }
  }

  // 3. Load any legacy subscriptions as fallback
  let subscriptions = await getAllPushSubscriptions();
  if (options?.targetEndpoint) {
    subscriptions = subscriptions.filter((s) => s.endpoint === options.targetEndpoint);
  }

  // 4. Fetch live odds from The Odds API (only runs when schedule matches or manual force check!)
  const firstUserApiKey = subscriptions.find((s) => s.oddsApiKey)?.oddsApiKey;
  const { events: externalEvents, remaining, used, fromCache } =
    await fetchOddsEventsWithQuotaProtection(options?.overrideApiKey || firstUserApiKey);

  // 5. Fetch upcoming matches from ESPN and strictly filter pre-match (not already started/live)
  const allRawMatches = await fetchUpcomingMatchesFromEspnDirect();
  const rawMatches = allRawMatches.filter((m) => m.status !== 'live');

  // 6. Resolve user's Risk Profile, Semaphore Thresholds, Weights & Bankroll from Firestore
  const referenceRisk: RiskProfileSettings =
    options?.overrideRiskSettings ||
    (cloudProfile?.riskSettings && cloudProfile.riskSettings.activeMode
      ? cloudProfile.riskSettings
      : subscriptions[0]?.riskSettings || DEFAULT_RISK_PROFILE_SETTINGS);

  const referenceSemaphore: SemaphoreThresholds =
    options?.overrideSemaphoreThresholds ||
    (cloudProfile?.semaphoreThresholds && cloudProfile.semaphoreThresholds.greenMinEdge !== undefined
      ? cloudProfile.semaphoreThresholds
      : subscriptions[0]?.semaphoreThresholds || DEFAULT_SEMAPHORE_THRESHOLDS);

  const referenceWeights: ModelWeights =
    cloudProfile?.weights || subscriptions[0]?.weights || DEFAULT_MODEL_WEIGHTS;

  const referenceBankroll: number =
    typeof cloudProfile?.bankroll === 'number'
      ? cloudProfile.bankroll
      : subscriptions[0]?.bankroll || DEFAULT_BANKROLL;

  const evaluateMatchesForUser = (
    userWeights: ModelWeights,
    userRisk: RiskProfileSettings,
    userSemaphore: SemaphoreThresholds,
    userBankroll: number
  ): ApostarPickSummary[] => {
    const picks: ApostarPickSummary[] = [];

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
      if (rec && rec.status === 'APOSTAR' && rec.satisfiesActiveProfile !== false) {
        picks.push({
          matchId: match.id,
          tournament: match.tournament,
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

    return picks.sort((a, b) => b.edge - a.edge);
  };

  const globalApostarPicks = evaluateMatchesForUser(
    referenceWeights,
    referenceRisk,
    referenceSemaphore,
    referenceBankroll
  );

  let notificationsSent = 0;

  // 7. Dispatch ALL pre-match 🟢 APOSTAR alerts directly to Telegram bot
  if (globalApostarPicks.length > 0) {
    const token = process.env.TELEGRAM_BOT_TOKEN || '8736180052:AAGqIjWCs2stWwZK3BO__Xv3wrOUZwLsbgI';
    const chatId = process.env.TELEGRAM_CHAT_ID || '5768108940';
    if (token && chatId) {
      for (const pick of globalApostarPicks) {
        const text =
          `🟢 <b>OPORTUNIDAD DETECTADA: APOSTAR</b>\n<i>Tenis • Alerta Automática</i>\n\n` +
          `🎾 <b>Partido:</b> ${pick.playerName} vs ${pick.opponentName}\n` +
          `🏆 <b>Torneo:</b> ${pick.tournament || 'ATP / WTA Tour'}\n` +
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
          await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: chatId,
              text,
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            }),
          });
          notificationsSent++;
        } catch (e) {
          console.warn('[Telegram] Error sending cron alert:', e);
        }
      }
    }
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
        : `Escaneo completado (${rawMatches.length} partidos pre-partido evaluados). Ningún partido superó los filtros del perfil activo en este corte.`,
  };
}
