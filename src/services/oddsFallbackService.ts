/**
 * Resilient Tennis Odds Fallback & Model Approximation Service
 *
 * Cascade order:
 * 1. 'the_odds_api'  -> Primary multi-bookmaker feed (handled via oddsService / /api/tennis/odds)
 * 2. 'fallback_1'    -> Polymarket Gamma API (verified live, keyless, CORS *, real ATP/WTA moneyline prices)
 * 3. 'fallback_2'    -> Bet Better Open Model API (verified live, keyless, CORS *, CC BY 4.0 fairOdds)
 * 4. 'model_approx'  -> Deterministic fallback from internal model winProbability (1 / p with margin)
 */

import type { ShadowBet, TennisMatch } from '../types/tennis.js';
import type {
  BookmakerDetail,
  MatchOddsComparison,
  RiskProfileSettings,
  SemaphoreThresholds,
} from './oddsService.js';

export type OddsSource = 'the_odds_api' | 'fallback_1' | 'fallback_2' | 'model_approx';

export interface FallbackBookmakerQuote {
  key: string;
  name: string;
  p1: number;
  p2: number;
}

export interface FallbackMatchEvent {
  home_team: string;
  away_team: string;
  source: 'fallback_1' | 'fallback_2';
  bookmaker: FallbackBookmakerQuote;
  updatedAt?: string;
}

export interface ModelApproxOddsResult {
  p1Odd: number;
  p2Odd: number;
  p1Prob: number;
  p2Prob: number;
  margin: number;
}

export interface GetOddsWithFallbackOptions {
  bankroll?: number;
  forceRefresh?: boolean;
  riskSettings?: RiskProfileSettings;
  semaphoreThresholds?: SemaphoreThresholds;
  approxMargin?: number;
  primaryEvents?: any[];
  primaryQuota?: { remaining: number | null; used: number | null };
  primaryBlockedReason?: string;
  skipPrimaryFetch?: boolean;
  apiKey?: string;
  shadowBets?: ShadowBet[];
}

export const DEFAULT_APPROX_MARGIN = 0.05;
const FALLBACK_CACHE_TTL_MS = 15 * 60 * 1000;
const FALLBACK_FETCH_TIMEOUT_MS = 5000;

let fallback1Cache: { timestamp: number; events: FallbackMatchEvent[] } = {
  timestamp: 0,
  events: [],
};

let fallback2Cache: { timestamp: number; events: FallbackMatchEvent[] } = {
  timestamp: 0,
  events: [],
};

/**
 * Normalizes player names for resilient cross-API matching.
 */
export function cleanFallbackPlayerName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fallbackPlayerNameMatches(nameA: string, nameB: string): boolean {
  const c1 = cleanFallbackPlayerName(nameA);
  const c2 = cleanFallbackPlayerName(nameB);
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;

  const tokens1 = c1.split(' ').filter(Boolean);
  const tokens2 = c2.split(' ').filter(Boolean);
  if (tokens1.length === 0 || tokens2.length === 0) return false;

  const last1 = tokens1[tokens1.length - 1];
  const last2 = tokens2[tokens2.length - 1];

  if (last1 === last2 && last1.length >= 3) {
    if (tokens1.length >= 2 && tokens2.length >= 2 && tokens1[0][0] !== tokens2[0][0]) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Generates approximate decimal odds from model win probability (0-100).
 * Clamps probability in [0.01, 0.99] to avoid division by zero / extreme values,
 * applies optional bookmaker overround margin (default 5%), and rounds to 2 decimals.
 */
export function computeModelApproxOdds(
  p1WinProbPercent: number,
  margin: number = DEFAULT_APPROX_MARGIN
): ModelApproxOddsResult {
  const rawPercent =
    typeof p1WinProbPercent === 'number' && Number.isFinite(p1WinProbPercent)
      ? p1WinProbPercent
      : 50;

  const p1 = Math.min(0.99, Math.max(0.01, rawPercent / 100));
  const p2 = Math.min(0.99, Math.max(0.01, 1 - p1));
  const safeMargin =
    typeof margin === 'number' && Number.isFinite(margin)
      ? Math.min(0.15, Math.max(0, margin))
      : DEFAULT_APPROX_MARGIN;

  const p1Odd = Math.round(Math.max(1.01, (1 / p1) * (1 - safeMargin)) * 100) / 100;
  const p2Odd = Math.round(Math.max(1.01, (1 / p2) * (1 - safeMargin)) * 100) / 100;

  return {
    p1Odd,
    p2Odd,
    p1Prob: Math.round(p1 * 1000) / 10,
    p2Prob: Math.round(p2 * 1000) / 10,
    margin: safeMargin,
  };
}

/**
 * Fallback 1 (Principal): Polymarket Gamma API (ATP series 10365, WTA series 10366)
 * Keyless, CORS Access-Control-Allow-Origin: *, real moneyline probabilities convertible to decimal odds.
 */
export async function fetchFallback1PolymarketOdds(
  forceRefresh: boolean = false
): Promise<FallbackMatchEvent[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    fallback1Cache.events.length > 0 &&
    now - fallback1Cache.timestamp < FALLBACK_CACHE_TTL_MS
  ) {
    return fallback1Cache.events;
  }

  const seriesIds = ['10365', '10366']; // 10365 = ATP Tour, 10366 = WTA Tour
  const collected: FallbackMatchEvent[] = [];

  try {
    const responses = await Promise.all(
      seriesIds.map((sid) =>
        fetch(
          `https://gamma-api.polymarket.com/events?series_id=${sid}&active=true&closed=false&limit=50`,
          {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(FALLBACK_FETCH_TIMEOUT_MS),
          }
        ).catch(() => null)
      )
    );

    for (const res of responses) {
      if (!res || !res.ok) continue;
      const events = await res.json().catch(() => null);
      if (!Array.isArray(events)) continue;

      for (const ev of events) {
        const markets = Array.isArray(ev?.markets) ? ev.markets : [];
        const moneyline =
          markets.find((m: any) => m?.sportsMarketType === 'moneyline') ||
          markets.find((m: any) => {
            const q = String(m?.question || '').toLowerCase();
            return !q.includes('games') && !q.includes('set') && !q.includes('handicap') && !q.includes('o/u');
          });
        if (!moneyline) continue;

        let outcomes: any = moneyline.outcomes;
        let outcomePrices: any = moneyline.outcomePrices;
        try {
          if (typeof outcomes === 'string') outcomes = JSON.parse(outcomes);
          if (typeof outcomePrices === 'string') outcomePrices = JSON.parse(outcomePrices);
        } catch {
          continue;
        }

        if (!Array.isArray(outcomes) || !Array.isArray(outcomePrices)) continue;
        if (outcomes.length !== 2 || outcomePrices.length !== 2) continue;

        const name1 = String(outcomes[0] || '').trim();
        const name2 = String(outcomes[1] || '').trim();
        const prob1 = Number(outcomePrices[0]);
        const prob2 = Number(outcomePrices[1]);

        if (
          !name1 ||
          !name2 ||
          name1.toLowerCase() === 'yes' ||
          name1.toLowerCase() === 'no' ||
          !Number.isFinite(prob1) ||
          !Number.isFinite(prob2) ||
          prob1 <= 0.01 ||
          prob1 >= 0.99 ||
          prob2 <= 0.01 ||
          prob2 >= 0.99
        ) {
          continue;
        }

        const odd1 = Math.round(Math.max(1.01, 1 / prob1) * 100) / 100;
        const odd2 = Math.round(Math.max(1.01, 1 / prob2) * 100) / 100;

        collected.push({
          home_team: name1,
          away_team: name2,
          source: 'fallback_1',
          bookmaker: {
            key: 'polymarket',
            name: 'Polymarket (Mercado)',
            p1: odd1,
            p2: odd2,
          },
          updatedAt: ev.updatedAt || ev.startDate,
        });
      }
    }

    fallback1Cache = { timestamp: now, events: collected };
  } catch {
    // Silent fallback: return empty so cascade continues cleanly
  }

  return collected;
}

/**
 * Fallback 2 (Secundaria): Bet Better Open Model API (ATP & WTA)
 * Keyless, CORS Access-Control-Allow-Origin: *, CC BY 4.0 fairOdds feed.
 */
export async function fetchFallback2BetBetterOdds(
  forceRefresh: boolean = false
): Promise<FallbackMatchEvent[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    fallback2Cache.events.length > 0 &&
    now - fallback2Cache.timestamp < FALLBACK_CACHE_TTL_MS
  ) {
    return fallback2Cache.events;
  }

  const urls = [
    'https://betbetter.world/tennis/atp/picks?format=json&free=1',
    'https://betbetter.world/tennis/wta/picks?format=json&free=1',
  ];
  const collected: FallbackMatchEvent[] = [];

  try {
    const responses = await Promise.all(
      urls.map((url) =>
        fetch(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(FALLBACK_FETCH_TIMEOUT_MS),
        }).catch(() => null)
      )
    );

    for (const res of responses) {
      if (!res || !res.ok) continue;
      const data = await res.json().catch(() => null);
      const picks = Array.isArray(data?.picks) ? data.picks : [];

      for (const pick of picks) {
        if (!pick || pick.locked) continue;
        if (pick.line !== null && pick.line !== undefined) continue;
        const marketText = String(pick.market || '').toLowerCase();
        if (/total|over|under|handicap|spread|sets|games/.test(marketText)) continue;

        const gameStr = String(pick.game || '').trim();
        const selection = String(pick.selection || '').trim();
        const fairOdds = Number(pick.fairOdds);
        if (!gameStr || !selection || !Number.isFinite(fairOdds) || fairOdds <= 1.01) continue;

        const parts = gameStr.split(/\s+(?:vs\.?|v\.?|@)\s+/i);
        if (parts.length !== 2) continue;

        const playerA = parts[0].trim();
        const playerB = parts[1].trim();
        if (!playerA || !playerB) continue;

        const selIsA = fallbackPlayerNameMatches(selection, playerA);
        const selIsB = fallbackPlayerNameMatches(selection, playerB);
        if (!selIsA && !selIsB) continue;

        const pSelRaw =
          typeof pick.winProbabilityPct === 'number' && Number.isFinite(pick.winProbabilityPct)
            ? pick.winProbabilityPct / 100
            : 1 / fairOdds;
        const pSel = Math.min(0.99, Math.max(0.01, pSelRaw));
        const pOpp = Math.min(0.99, Math.max(0.01, 1 - pSel));

        const selOdd = Math.round(Math.max(1.01, fairOdds) * 100) / 100;
        const oppOdd = Math.round(Math.max(1.01, 1 / pOpp) * 100) / 100;

        collected.push({
          home_team: playerA,
          away_team: playerB,
          source: 'fallback_2',
          bookmaker: {
            key: 'betbetter',
            name: 'Bet Better (Fair)',
            p1: selIsA ? selOdd : oppOdd,
            p2: selIsA ? oppOdd : selOdd,
          },
          updatedAt: data?.updatedUtc || pick.gameTimeUtc,
        });
      }
    }

    fallback2Cache = { timestamp: now, events: collected };
  } catch {
    // Silent fallback: return empty so cascade continues cleanly
  }

  return collected;
}

export function extractBookmakersFromFallbackEvents(
  match: TennisMatch,
  events: FallbackMatchEvent[]
): BookmakerDetail[] {
  if (!events || events.length === 0) return [];
  const p1Name = match.player1.name;
  const p2Name = match.player2.name;

  const found = events.find((evt) => {
    const direct =
      fallbackPlayerNameMatches(evt.home_team, p1Name) &&
      fallbackPlayerNameMatches(evt.away_team, p2Name);
    const swapped =
      fallbackPlayerNameMatches(evt.home_team, p2Name) &&
      fallbackPlayerNameMatches(evt.away_team, p1Name);
    return direct || swapped;
  });

  if (!found) return [];

  const direct =
    fallbackPlayerNameMatches(found.home_team, p1Name) &&
    fallbackPlayerNameMatches(found.away_team, p2Name);

  const p1Odd = direct ? found.bookmaker.p1 : found.bookmaker.p2;
  const p2Odd = direct ? found.bookmaker.p2 : found.bookmaker.p1;
  if (p1Odd <= 1.01 || p2Odd <= 1.01) return [];

  return [
    {
      key: found.bookmaker.key,
      name: found.bookmaker.name,
      p1: p1Odd,
      p2: p2Odd,
    },
  ];
}

export function clearFallbackOddsCache(): void {
  fallback1Cache = { timestamp: 0, events: [] };
  fallback2Cache = { timestamp: 0, events: [] };
}

/**
 * Standalone fail-safe cascade entrypoint:
 * 1) The Odds API -> 2) fallback_1 (Polymarket) -> 3) fallback_2 (Bet Better) -> 4) model_approx
 */
export async function getOddsWithFallback(
  matches: TennisMatch[],
  options: GetOddsWithFallbackOptions = {}
): Promise<Map<string, MatchOddsComparison>> {
  const oddsService = await import('./oddsService.js');
  return oddsService.resolveOddsWithFallbackCascade(matches, options);
}
