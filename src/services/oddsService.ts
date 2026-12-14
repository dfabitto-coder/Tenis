/**
 * Tennis Odds & Value Betting Engine (Multi-Bookmaker Consenso & Best Odds)
 * [FIX] Si no hay datos reales (isLiveApi = false), NO genera cuotas sintéticas.
 */

import { ShadowBet, TennisMatch } from '../types/tennis';
import { syncWebPushProfileToServer } from '../utils/notifications.js';
import {
  OddsSource,
  DEFAULT_APPROX_MARGIN,
  GetOddsWithFallbackOptions,
  FallbackMatchEvent,
  computeModelApproxOdds,
  fetchFallback1PolymarketOdds,
  fetchFallback2BetBetterOdds,
  extractBookmakersFromFallbackEvents,
} from './oddsFallbackService.js';

export type { OddsSource };
export { computeModelApproxOdds };

export type BetStatus = 'APOSTAR' | 'DUDOSO' | 'NO_APOSTAR';

export type RiskProfileMode = 'value_puro' | 'favoritos_seguros';

export interface ValuePuroConfig {
  minEdge: number;
  minOdd: number;
  maxOdd: number;
}

export interface FavoritosSegurosConfig {
  minModelProb: number;
  minOdd: number;
  maxOdd: number;
  minEdge: number;
}

export interface RiskProfileSettings {
  activeMode: RiskProfileMode;
  valuePuro: ValuePuroConfig;
  favoritosSeguros: FavoritosSegurosConfig;
}

export interface SemaphoreThresholds {
  greenEdge: number;
  yellowEdge: number;
}

export const DEFAULT_VALUE_PURO_CONFIG: ValuePuroConfig = {
  minEdge: 4.2,
  minOdd: 1.01,
  maxOdd: 15.0,
};

export const DEFAULT_FAVORITOS_SEGUROS_CONFIG: FavoritosSegurosConfig = {
  minModelProb: 65,
  minOdd: 1.30,
  maxOdd: 1.65,
  minEdge: 1.0,
};

export const DEFAULT_RISK_PROFILE_SETTINGS: RiskProfileSettings = {
  activeMode: 'value_puro',
  valuePuro: { ...DEFAULT_VALUE_PURO_CONFIG },
  favoritosSeguros: { ...DEFAULT_FAVORITOS_SEGUROS_CONFIG },
};

export const DEFAULT_SEMAPHORE_THRESHOLDS: SemaphoreThresholds = {
  greenEdge: 4.2,
  yellowEdge: 2.0,
};

export const RISK_PROFILE_STORAGE_KEY = 'acepredict_risk_profile_settings_v1';
export const SEMAPHORE_STORAGE_KEY = 'acepredict_semaphore_thresholds_v1';

export function loadRiskProfileSettings(): RiskProfileSettings {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(RISK_PROFILE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          activeMode: parsed.activeMode === 'favoritos_seguros' ? 'favoritos_seguros' : 'value_puro',
          valuePuro: { ...DEFAULT_VALUE_PURO_CONFIG, ...parsed.valuePuro },
          favoritosSeguros: { ...DEFAULT_FAVORITOS_SEGUROS_CONFIG, ...parsed.favoritosSeguros },
        };
      }
    } catch { }
  }
  return {
    activeMode: 'value_puro',
    valuePuro: { ...DEFAULT_VALUE_PURO_CONFIG },
    favoritosSeguros: { ...DEFAULT_FAVORITOS_SEGUROS_CONFIG },
  };
}

export function saveRiskProfileSettings(settings: RiskProfileSettings): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(RISK_PROFILE_STORAGE_KEY, JSON.stringify(settings));
      syncWebPushProfileToServer({ riskSettings: settings }).catch(() => { });
    } catch { }
  }
}

export function loadSemaphoreThresholds(): SemaphoreThresholds {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem(SEMAPHORE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          greenEdge: typeof parsed.greenEdge === 'number' ? parsed.greenEdge : DEFAULT_SEMAPHORE_THRESHOLDS.greenEdge,
          yellowEdge: typeof parsed.yellowEdge === 'number' ? parsed.yellowEdge : DEFAULT_SEMAPHORE_THRESHOLDS.yellowEdge,
        };
      }
    } catch { }
  }
  return { ...DEFAULT_SEMAPHORE_THRESHOLDS };
}

export function saveSemaphoreThresholds(thresholds: SemaphoreThresholds): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SEMAPHORE_STORAGE_KEY, JSON.stringify(thresholds));
      syncWebPushProfileToServer({ semaphoreThresholds: thresholds }).catch(() => { });
    } catch { }
  }
}

export interface BookmakerQuote {
  p1: number;
  p2: number;
}

export interface BookmakerDetail {
  key: string;
  name: string;
  p1: number;
  p2: number;
  isOutlierP1?: boolean;
  isOutlierP2?: boolean;
  outlierReasonP1?: string;
  outlierReasonP2?: string;
}

export interface ConsensusQuote {
  p1: number;
  p2: number;
  count: number;
  impliedProbP1: number;
  impliedProbP2: number;
}

export interface PinnacleBenchmark {
  hasPinnacle: boolean;
  pinnacleP1: number;
  pinnacleP2: number;
  pinnacleVigPercent: number;
  fairOddP1: number;
  fairOddP2: number;
  fairProbP1: number;
  fairProbP2: number;
  beatPinnacleP1: boolean;
  beatPinnacleP2: boolean;
  pinnacleEdgeP1: number;
  pinnacleEdgeP2: number;
}

export interface PlayerBetOption {
  playerName: string;
  opponentName: string;
  appProb: number;
  bookmaker: string;
  odd: number;
  consensusOdd: number;
  impliedProb: number;
  edge: number;
  status: BetStatus;
  kellyStakeUnits: number;
  kellyStakePercent: number;
  isOutlierOdd?: boolean;
  usedConsensusForStake?: boolean;
  outlierWarning?: string;
  pinnacleFairOdd: number;
  pinnacleEdge: number;
  beatsPinnacleFair: boolean;
  isDoubleSignal: boolean;
  satisfiesActiveProfile?: boolean;
  profileFailureReasons?: string[];
  isEdgeOutOfRange?: boolean;
  isShadowCandidate?: boolean;
  shadowKellyStakeUnits?: number;
  shadowKellyStakePercent?: number;
  shadowLockedReason?: string;
}

export const MAX_VALID_EDGE_PERCENT = 7.0;
export const MAX_BOOKMAKER_STALE_MS = 6 * 60 * 60 * 1000; // 6 hours

export function isBookmakerQuoteFresh(lastUpdate?: string, nowMs: number = Date.now()): boolean {
  if (!lastUpdate || typeof lastUpdate !== 'string') return false;
  const ts = Date.parse(lastUpdate);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return nowMs - ts <= MAX_BOOKMAKER_STALE_MS;
}

export const SHADOW_MIN_SETTLED_BETS = 50;

export interface ShadowGateState {
  isLocked: boolean;
  settledCount: number;
  requiredCount: number;
  totalProfit: number;
  roi: number;
  reason: string;
}

export function evaluateShadowGate(shadowBets: ShadowBet[] = []): ShadowGateState {
  let settledCount = 0;
  let totalProfit = 0;
  for (const bet of shadowBets) {
    if (bet.status === 'won' || bet.status === 'lost') {
      settledCount += 1;
      totalProfit += Number.isFinite(bet.profit) ? bet.profit : 0;
    }
  }
  const roi = Math.round((totalProfit / DEFAULT_BANKROLL) * 10000) / 100;
  const hasSample = settledCount >= SHADOW_MIN_SETTLED_BETS;
  const hasPositiveProfit = totalProfit > 0;
  const isLocked = !hasSample || !hasPositiveProfit;
  const reason = !hasSample
    ? `Modo Sombra obligatorio (${settledCount}/${SHADOW_MIN_SETTLED_BETS} liquidadas · sin dinero real)`
    : !hasPositiveProfit
    ? `Modo Sombra bloqueado (ROI ${roi.toFixed(2)}% ≤ 0% en ${settledCount} liquidadas)`
    : `Validado (${settledCount} liquidadas · ROI +${roi.toFixed(2)}%)`;

  return {
    isLocked,
    settledCount,
    requiredCount: SHADOW_MIN_SETTLED_BETS,
    totalProfit: Math.round(totalProfit * 100) / 100,
    roi,
    reason,
  };
}

export interface MatchOddsComparison {
  matchId: string;
  tournament: string;
  player1Name: string;
  player2Name: string;
  availableBookmakers: BookmakerDetail[];
  consensus: ConsensusQuote;
  pinnacle: BookmakerQuote;
  bet365: BookmakerQuote;
  pinnacleBenchmark: PinnacleBenchmark;
  bestOptionP1: PlayerBetOption;
  bestOptionP2: PlayerBetOption;
  recommendedPick: PlayerBetOption | null;
  isLiveApi: boolean;
  oddsSource?: OddsSource;
  sourceLabel: string;
  updatedAt: string;
  requestsRemaining?: number | null;
  requestsUsed?: number | null;
  blockedReason?: string;
  shadowGate?: ShadowGateState;
}

export const ODDS_STORAGE_KEY = 'tenis_odds_api_key';
export const BANKROLL_STORAGE_KEY = 'tenis_bankroll_units';
export const ODDS_CACHE_STORAGE_KEY = 'tenis_odds_api_events_cache_v4';
export const DEFAULT_BANKROLL = 1000;
export const MAX_STAKE_PERCENT = 0.03;
export const KELLY_FRACTION = 0.25;
export const CLIENT_CACHE_TTL_MS = 25 * 60 * 1000;

export const BOOKMAKER_DISPLAY_NAMES: Record<string, string> = {
  pinnacle: 'Pinnacle',
  bet365: 'Bet365',
  draftkings: 'DraftKings',
  fanduel: 'FanDuel',
  onexbet: '1xBet',
  '1xbet': '1xBet',
  betmgm: 'BetMGM',
  bovada: 'Bovada',
  betonlineag: 'BetOnline',
  unibet: 'Unibet',
  unibet_eu: 'Unibet',
  unibet_uk: 'Unibet',
  williamhill: 'William Hill',
  betfair_ex_eu: 'Betfair',
  betfair_sb_uk: 'Betfair SB',
  ladbrokes: 'Ladbrokes',
};

export function getSavedOddsApiKey(): string {
  try {
    return localStorage.getItem(ODDS_STORAGE_KEY) || (import.meta as any).env?.VITE_ODDS_API_KEY || '';
  } catch {
    return '';
  }
}

export function saveOddsApiKey(key: string): void {
  try {
    localStorage.setItem(ODDS_STORAGE_KEY, key.trim());
    localStorage.removeItem(ODDS_CACHE_STORAGE_KEY);
  } catch { }
}

export function getSavedBankroll(): number {
  try {
    const val = localStorage.getItem(BANKROLL_STORAGE_KEY);
    if (val) {
      const num = parseFloat(val);
      if (!isNaN(num) && num > 0) return num;
    }
  } catch { }
  return DEFAULT_BANKROLL;
}

export function saveBankroll(amount: number): void {
  try {
    localStorage.setItem(BANKROLL_STORAGE_KEY, String(Math.max(10, amount)));
  } catch { }
}

export function calculateEdge(appProbPercent: number, decimalOdd: number): number {
  if (decimalOdd <= 1.01) return 0;
  const impliedProb = (1 / decimalOdd) * 100;
  return Math.round((appProbPercent - impliedProb) * 10) / 10;
}

export function evaluateRiskProfile(
  option: { appProb: number; odd: number; edge: number },
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds,
  isLiveApi: boolean = true
): { satisfies: boolean; failureReasons: string[] } {
  const settings = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);
  const reasons: string[] = [];

  // BLOQUEO DE CUOTAS SINTÉTICAS
  if (!isLiveApi) {
    return {
      satisfies: false,
      failureReasons: ['Esperando cuotas reales de la API'],
    };
  }

  if (option.edge > 7.0) {
    return {
      satisfies: false,
      failureReasons: [`Ventaja Irreal (+${option.edge}%) > Límite (7.0%).`]
    };
  }

  if (settings.activeMode === 'value_puro') {
    const { minEdge, minOdd, maxOdd } = settings.valuePuro;
    const effectiveMinEdge = Math.max(minEdge, currentSemaphore?.greenEdge ?? minEdge);
    if (option.edge < effectiveMinEdge) {
      reasons.push(`Ventaja (${option.edge >= 0 ? '+' : ''}${option.edge}%) < mín (+${effectiveMinEdge}%)`);
    }
    if (option.odd < minOdd) {
      reasons.push(`Cuota (@${option.odd.toFixed(2)}) < mín (@${minOdd.toFixed(2)})`);
    }
    if (option.odd > maxOdd) {
      reasons.push(`Cuota (@${option.odd.toFixed(2)}) > máx (@${maxOdd.toFixed(2)})`);
    }
    return { satisfies: reasons.length === 0, failureReasons: reasons };
  } else {
    const { minModelProb, minOdd, maxOdd, minEdge } = settings.favoritosSeguros;
    if (option.appProb < minModelProb) {
      reasons.push(`Probabilidad (${option.appProb}%) < mín (${minModelProb}%)`);
    }
    if (option.odd < minOdd) {
      reasons.push(`Cuota (@${option.odd.toFixed(2)}) < mín (@${minOdd.toFixed(2)})`);
    }
    if (option.odd > maxOdd) {
      reasons.push(`Cuota (@${option.odd.toFixed(2)}) > máx (@${maxOdd.toFixed(2)})`);
    }
    if (option.edge < minEdge) {
      reasons.push(`Ventaja (${option.edge >= 0 ? '+' : ''}${option.edge}%) < mín (+${minEdge}%)`);
    }
    return { satisfies: reasons.length === 0, failureReasons: reasons };
  }
}

export function getBetStatus(
  edge: number,
  appProb?: number,
  odd?: number,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds,
  isLiveApi: boolean = true
): BetStatus {
  if (!isLiveApi) return 'NO_APOSTAR';
  if (edge > 7.0) return 'NO_APOSTAR';

  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : undefined);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);

  const green = currentSemaphore.greenEdge ?? 4.2;
  const yellow = currentSemaphore.yellowEdge ?? 2.0;

  if (currentRisk && appProb !== undefined && odd !== undefined) {
    const evalResult = evaluateRiskProfile({ appProb, odd, edge }, currentRisk, currentSemaphore, isLiveApi);
    if (evalResult.satisfies) {
      return 'APOSTAR';
    }
    if (currentRisk.activeMode === 'value_puro') {
      const { minOdd, maxOdd, minEdge } = currentRisk.valuePuro;
      const effectiveMinEdge = Math.max(minEdge, green);
      if (odd >= minOdd && odd <= maxOdd && edge >= yellow && edge < effectiveMinEdge) {
        return 'DUDOSO';
      }
    }
    return 'NO_APOSTAR';
  }

  if (edge >= green) return 'APOSTAR';
  if (edge >= yellow) return 'DUDOSO';
  return 'NO_APOSTAR';
}

export function calculateQuarterKellyStake(
  appProbPercent: number,
  decimalOdd: number,
  bankroll: number = DEFAULT_BANKROLL,
  maxCapPercent: number = MAX_STAKE_PERCENT
): { units: number; percent: number } {
  if (decimalOdd <= 1.01 || appProbPercent <= 0) {
    return { units: 0, percent: 0 };
  }

  const p = appProbPercent / 100;
  const b = decimalOdd - 1;
  const q = 1 - p;

  const fullKelly = (b * p - q) / b;
  if (fullKelly <= 0) {
    return { units: 0, percent: 0 };
  }

  const quarterKelly = fullKelly * KELLY_FRACTION;
  const cappedFraction = Math.min(maxCapPercent, Math.max(0, quarterKelly));

  const units = Math.round(bankroll * cappedFraction * 10) / 10;
  const percent = Math.round(cappedFraction * 1000) / 10;

  return { units, percent };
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

  if (lastName1 && lastName2 && lastName1 === lastName2) {
    if (tokens1.length >= 2 && tokens2.length >= 2 && tokens1[0][0] !== tokens2[0][0]) {
      return false;
    }
    return true;
  }
  return false;
}

// Generador de fallback SOLO si es estrictamente necesario para estructura, pero marcado como falso
export function generateDeterministicMarketOdds(
  p1Prob: number,
  matchId: string
): {
  bookmakers: BookmakerDetail[];
  pinnacle: BookmakerQuote;
  bet365: BookmakerQuote;
} {
  let hash = 0;
  for (let i = 0; i < matchId.length; i++) {
    hash = (hash << 5) - hash + matchId.charCodeAt(i);
    hash |= 0;
  }
  const variance = ((Math.abs(hash) % 100) - 50) / 1000;
  const marketProbP1 = Math.max(0.15, Math.min(0.85, (p1Prob / 100) + variance));
  const marketProbP2 = 1.0 - marketProbP1;

  const bookies = [
    { key: 'pinnacle', name: 'Pinnacle', vig: 1.024, bias: 0 },
    { key: 'bet365', name: 'Bet365', vig: 1.050, bias: 0.005 },
    { key: 'draftkings', name: 'DraftKings', vig: 1.052, bias: -0.008 },
    { key: 'fanduel', name: 'FanDuel', vig: 1.048, bias: 0.006 },
    { key: '1xbet', name: '1xBet', vig: 1.038, bias: -0.004 },
    { key: 'betmgm', name: 'BetMGM', vig: 1.055, bias: 0.003 },
  ];

  const bookmakers: BookmakerDetail[] = bookies.map((b) => {
    const adjP1 = Math.max(0.12, Math.min(0.88, marketProbP1 + b.bias));
    const adjP2 = 1 - adjP1;
    const odd1 = Math.round(Math.max(1.05, Math.min(18.0, 1 / (adjP1 * b.vig))) * 100) / 100;
    const odd2 = Math.round(Math.max(1.05, Math.min(18.0, 1 / (adjP2 * b.vig))) * 100) / 100;
    return { key: b.key, name: b.name, p1: odd1, p2: odd2 };
  });

  const pin = bookmakers.find((b) => b.key === 'pinnacle') || bookmakers[0];
  const b365 = bookmakers.find((b) => b.key === 'bet365') || bookmakers[1];

  return { bookmakers, pinnacle: { p1: pin.p1, p2: pin.p2 }, bet365: { p1: b365.p1, p2: b365.p2 } };
}

export function getOrCreateMatchOdds(
  match: TennisMatch,
  oddsMap?: Map<string, MatchOddsComparison>,
  bankroll: number = DEFAULT_BANKROLL,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds,
  shadowBets?: ShadowBet[]
): MatchOddsComparison {
  if (oddsMap && oddsMap.has(match.id)) {
    return oddsMap.get(match.id)!;
  }
  const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
  const p1Prob = isP1Favored ? match.aiPrediction.winProbability : 100 - match.aiPrediction.winProbability;
  const approx = computeModelApproxOdds(p1Prob, DEFAULT_APPROX_MARGIN);

  return buildMatchOddsComparison(
    match,
    [{ key: 'model_approx', name: 'Cuota estimada', p1: approx.p1Odd, p2: approx.p2Odd }],
    false,
    'Cuota estimada del modelo',
    bankroll,
    undefined,
    riskSettings,
    semaphoreThresholds,
    undefined,
    'model_approx',
    shadowBets
  );
}

export function calculateMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

export function buildMatchOddsComparison(
  match: TennisMatch,
  availableBookmakers: BookmakerDetail[],
  isLiveApi: boolean,
  sourceLabel: string,
  bankroll: number = DEFAULT_BANKROLL,
  quotaInfo?: { remaining: number | null; used: number | null },
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds,
  blockedReason?: string,
  oddsSource?: OddsSource,
  shadowBets?: ShadowBet[]
): MatchOddsComparison {
  const effectiveSource: OddsSource = oddsSource || (isLiveApi ? 'the_odds_api' : 'model_approx');
  const shadowGate = evaluateShadowGate(shadowBets);

  // [FIX] Si no hay datos reales NI bookmakers de fallback/estimación, devolvemos estructura vacía
  if (!isLiveApi && availableBookmakers.length === 0) {
    const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
    const p1AppProb = isP1Favored ? match.aiPrediction.winProbability : Math.round((100 - match.aiPrediction.winProbability) * 10) / 10;
    const p2AppProb = Math.round((100 - p1AppProb) * 10) / 10;

    return {
      matchId: match.id,
      tournament: match.tournament,
      player1Name: match.player1.name,
      player2Name: match.player2.name,
      availableBookmakers: [],
      consensus: { p1: 0, p2: 0, count: 0, impliedProbP1: 0, impliedProbP2: 0 },
      pinnacle: { p1: 0, p2: 0 },
      bet365: { p1: 0, p2: 0 },
      pinnacleBenchmark: {
        hasPinnacle: false, pinnacleP1: 0, pinnacleP2: 0, pinnacleVigPercent: 0,
        fairOddP1: 0, fairOddP2: 0, fairProbP1: 0, fairProbP2: 0,
        beatPinnacleP1: false, beatPinnacleP2: false, pinnacleEdgeP1: 0, pinnacleEdgeP2: 0
      },
      bestOptionP1: {
        playerName: match.player1.name, opponentName: match.player2.name,
        appProb: p1AppProb, bookmaker: 'Sin Datos Reales', odd: 0, consensusOdd: 0,
        impliedProb: 0, edge: 0, status: 'NO_APOSTAR',
        kellyStakeUnits: 0, kellyStakePercent: 0,
        pinnacleFairOdd: 0, pinnacleEdge: 0, beatsPinnacleFair: false, isDoubleSignal: false,
        profileFailureReasons: ['Esperando cuotas reales de la API']
      },
      bestOptionP2: {
        playerName: match.player2.name, opponentName: match.player1.name,
        appProb: p2AppProb, bookmaker: 'Sin Datos Reales', odd: 0, consensusOdd: 0,
        impliedProb: 0, edge: 0, status: 'NO_APOSTAR',
        kellyStakeUnits: 0, kellyStakePercent: 0,
        pinnacleFairOdd: 0, pinnacleEdge: 0, beatsPinnacleFair: false, isDoubleSignal: false,
        profileFailureReasons: ['Esperando cuotas reales de la API']
      },
      recommendedPick: null,
      isLiveApi: false,
      oddsSource: effectiveSource,
      sourceLabel: blockedReason || sourceLabel || 'Sin cuotas activas en The Odds API',
      updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      requestsRemaining: quotaInfo?.remaining ?? null,
      requestsUsed: quotaInfo?.used ?? null,
      blockedReason,
    };
  }

  // Modo Fallback (Polymarket / Bet Better) o Cuota Estimada del Modelo (model_approx):
  // Muestra cuotas decimales utilizables sin activar señales verdes reales ni alertas Telegram.
  if (!isLiveApi && availableBookmakers.length > 0) {
    const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
    const p1AppProb = isP1Favored ? match.aiPrediction.winProbability : Math.round((100 - match.aiPrediction.winProbability) * 10) / 10;
    const p2AppProb = Math.round((100 - p1AppProb) * 10) / 10;

    const p1Avg = Math.round((availableBookmakers.reduce((s, b) => s + b.p1, 0) / availableBookmakers.length) * 100) / 100;
    const p2Avg = Math.round((availableBookmakers.reduce((s, b) => s + b.p2, 0) / availableBookmakers.length) * 100) / 100;
    const p1Implied = p1Avg > 1.01 ? Math.round((1 / p1Avg) * 1000) / 10 : 0;
    const p2Implied = p2Avg > 1.01 ? Math.round((1 / p2Avg) * 1000) / 10 : 0;
    const p1Edge = calculateEdge(p1AppProb, p1Avg);
    const p2Edge = calculateEdge(p2AppProb, p2Avg);
    const labelBookie = availableBookmakers[0].name;
    const reason =
      effectiveSource === 'model_approx'
        ? 'Sin casa real (ref. modelo)'
        : 'Respaldo sin consenso multicasa';

    const bestOptionP1: PlayerBetOption = {
      playerName: match.player1.name,
      opponentName: match.player2.name,
      appProb: p1AppProb,
      bookmaker: labelBookie,
      odd: p1Avg,
      consensusOdd: p1Avg,
      impliedProb: p1Implied,
      edge: p1Edge,
      status: 'NO_APOSTAR',
      kellyStakeUnits: 0,
      kellyStakePercent: 0,
      satisfiesActiveProfile: false,
      profileFailureReasons: [reason],
      isEdgeOutOfRange: p1Edge > MAX_VALID_EDGE_PERCENT,
      pinnacleFairOdd: 0,
      pinnacleEdge: 0,
      beatsPinnacleFair: false,
      isDoubleSignal: false,
    };

    const bestOptionP2: PlayerBetOption = {
      playerName: match.player2.name,
      opponentName: match.player1.name,
      appProb: p2AppProb,
      bookmaker: labelBookie,
      odd: p2Avg,
      consensusOdd: p2Avg,
      impliedProb: p2Implied,
      edge: p2Edge,
      status: 'NO_APOSTAR',
      kellyStakeUnits: 0,
      kellyStakePercent: 0,
      satisfiesActiveProfile: false,
      profileFailureReasons: [reason],
      isEdgeOutOfRange: p2Edge > MAX_VALID_EDGE_PERCENT,
      pinnacleFairOdd: 0,
      pinnacleEdge: 0,
      beatsPinnacleFair: false,
      isDoubleSignal: false,
    };

    return {
      matchId: match.id,
      tournament: match.tournament,
      player1Name: match.player1.name,
      player2Name: match.player2.name,
      availableBookmakers: effectiveSource === 'model_approx' ? [] : availableBookmakers,
      consensus: {
        p1: p1Avg,
        p2: p2Avg,
        count: effectiveSource === 'model_approx' ? 0 : availableBookmakers.length,
        impliedProbP1: p1Implied,
        impliedProbP2: p2Implied,
      },
      pinnacle: { p1: 0, p2: 0 },
      bet365: { p1: 0, p2: 0 },
      pinnacleBenchmark: {
        hasPinnacle: false,
        pinnacleP1: 0,
        pinnacleP2: 0,
        pinnacleVigPercent: 0,
        fairOddP1: 0,
        fairOddP2: 0,
        fairProbP1: 0,
        fairProbP2: 0,
        beatPinnacleP1: false,
        beatPinnacleP2: false,
        pinnacleEdgeP1: 0,
        pinnacleEdgeP2: 0,
      },
      bestOptionP1,
      bestOptionP2,
      recommendedPick: p1Edge >= p2Edge ? bestOptionP1 : bestOptionP2,
      isLiveApi: false,
      oddsSource: effectiveSource,
      sourceLabel,
      updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      requestsRemaining: quotaInfo?.remaining ?? null,
      requestsUsed: quotaInfo?.used ?? null,
      blockedReason,
    };
  }

  // --- LÓGICA NORMAL SI HAY DATOS REALES (isLiveApi = true) ---
  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);

  const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
  const p1AppProb = isP1Favored ? match.aiPrediction.winProbability : Math.round((100 - match.aiPrediction.winProbability) * 10) / 10;
  const p2AppProb = Math.round((100 - p1AppProb) * 10) / 10;

  const rawBookies = availableBookmakers.length > 0 ? availableBookmakers : [];
  
  // Si por algún motivo llegamos aquí sin bookies reales (raro), usamos fallback pero marcamos como falso internamente
  if (rawBookies.length === 0) {
     // Esto no debería pasar si isLiveApi es true, pero por seguridad:
     return buildMatchOddsComparison(match, [], false, sourceLabel, bankroll, quotaInfo, riskSettings, semaphoreThresholds);
  }

  const safeBookies: BookmakerDetail[] = rawBookies.map((b) => {
    const othersP1 = rawBookies.filter((x) => x.key !== b.key).map((x) => x.p1);
    const medianRestP1 = othersP1.length > 0 ? calculateMedian(othersP1) : b.p1;
    const discP1 = medianRestP1 > 0 ? Math.abs(b.p1 - medianRestP1) / medianRestP1 : 0;
    const isOutlierP1 = discP1 > 0.20 && rawBookies.length >= 2;

    const othersP2 = rawBookies.filter((x) => x.key !== b.key).map((x) => x.p2);
    const medianRestP2 = othersP2.length > 0 ? calculateMedian(othersP2) : b.p2;
    const discP2 = medianRestP2 > 0 ? Math.abs(b.p2 - medianRestP2) / medianRestP2 : 0;
    const isOutlierP2 = discP2 > 0.20 && rawBookies.length >= 2;

    return {
      ...b,
      isOutlierP1, isOutlierP2,
      outlierReasonP1: isOutlierP1 ? `Cuota Atípica: ${b.p1} difiere ${(discP1 * 100).toFixed(1)}%` : undefined,
      outlierReasonP2: isOutlierP2 ? `Cuota Atípica: ${b.p2} difiere ${(discP2 * 100).toFixed(1)}%` : undefined,
    };
  });

  const nonOutliersP1 = safeBookies.filter((b) => !b.isOutlierP1);
  const allP1Disagree = safeBookies.length >= 2 && nonOutliersP1.length === 0;
  const pinOnly = safeBookies.filter((b) => b.key === 'pinnacle');
  const cleanListP1 = nonOutliersP1.length > 0 ? nonOutliersP1 : pinOnly.length > 0 ? pinOnly : safeBookies;
  const avgP1 = Math.round((cleanListP1.reduce((acc, b) => acc + b.p1, 0) / cleanListP1.length) * 100) / 100;

  const nonOutliersP2 = safeBookies.filter((b) => !b.isOutlierP2);
  const allP2Disagree = safeBookies.length >= 2 && nonOutliersP2.length === 0;
  const cleanListP2 = nonOutliersP2.length > 0 ? nonOutliersP2 : pinOnly.length > 0 ? pinOnly : safeBookies;
  const avgP2 = Math.round((cleanListP2.reduce((acc, b) => acc + b.p2, 0) / cleanListP2.length) * 100) / 100;
  const unresolvedDisagreement = (allP1Disagree || allP2Disagree) && pinOnly.length === 0;

  const consensus: ConsensusQuote = {
    p1: avgP1, p2: avgP2, count: safeBookies.length,
    impliedProbP1: Math.round((1 / avgP1) * 1000) / 10,
    impliedProbP2: Math.round((1 / avgP2) * 1000) / 10,
  };

  const validP1Candidates = safeBookies.filter((b) => !b.isOutlierP1);
  const bestP1Bookie = validP1Candidates.length > 0
    ? validP1Candidates.reduce((max, b) => b.p1 > max.p1 ? b : max, validP1Candidates[0])
    : safeBookies.reduce((max, b) => b.p1 > max.p1 ? b : max, safeBookies[0]);

  const validP2Candidates = safeBookies.filter((b) => !b.isOutlierP2);
  const bestP2Bookie = validP2Candidates.length > 0
    ? validP2Candidates.reduce((max, b) => b.p2 > max.p2 ? b : max, validP2Candidates[0])
    : safeBookies.reduce((max, b) => b.p2 > max.p2 ? b : max, safeBookies[0]);

  const p1HasOutlier = safeBookies.some((b) => b.isOutlierP1);
  const p2HasOutlier = safeBookies.some((b) => b.isOutlierP2);

  const p1BestOdd = bestP1Bookie.p1;
  const p1StakeOdd = avgP1;
  const p1Implied = Math.round((1 / avgP1) * 1000) / 10;
  const p1Edge = calculateEdge(p1AppProb, avgP1);

  const p1Eval = evaluateRiskProfile({ appProb: p1AppProb, odd: p1BestOdd, edge: p1Edge }, currentRisk, currentSemaphore, true);
  const p1Status = getBetStatus(p1Edge, p1AppProb, p1BestOdd, currentRisk, currentSemaphore, true);
  const p1Kelly = calculateQuarterKellyStake(p1AppProb, p1StakeOdd, bankroll);

  const bestOptionP1: PlayerBetOption = {
    playerName: match.player1.name, opponentName: match.player2.name,
    appProb: p1AppProb, bookmaker: 'Consenso Real', odd: avgP1, consensusOdd: avgP1,
    impliedProb: p1Implied, edge: p1Edge, status: p1Status,
    kellyStakeUnits: p1Status === 'APOSTAR' ? p1Kelly.units : 0,
    kellyStakePercent: p1Status === 'APOSTAR' ? p1Kelly.percent : 0,
    isOutlierOdd: p1HasOutlier, usedConsensusForStake: p1HasOutlier,
    outlierWarning: p1HasOutlier ? `Cuota Atípica detectada. Stake calculado con consenso.` : undefined,
    satisfiesActiveProfile: p1Eval.satisfies, profileFailureReasons: p1Eval.failureReasons,
    isEdgeOutOfRange: p1Edge > MAX_VALID_EDGE_PERCENT,
    pinnacleFairOdd: 0, pinnacleEdge: 0, beatsPinnacleFair: false, isDoubleSignal: false,
  };

  const p2BestOdd = bestP2Bookie.p2;
  const p2StakeOdd = avgP2;
  const p2Implied = Math.round((1 / avgP2) * 1000) / 10;
  const p2Edge = calculateEdge(p2AppProb, avgP2);

  const p2Eval = evaluateRiskProfile({ appProb: p2AppProb, odd: p2BestOdd, edge: p2Edge }, currentRisk, currentSemaphore, true);
  const p2Status = getBetStatus(p2Edge, p2AppProb, p2BestOdd, currentRisk, currentSemaphore, true);
  const p2Kelly = calculateQuarterKellyStake(p2AppProb, p2StakeOdd, bankroll);

  const bestOptionP2: PlayerBetOption = {
    playerName: match.player2.name, opponentName: match.player1.name,
    appProb: p2AppProb, bookmaker: 'Consenso Real', odd: avgP2, consensusOdd: avgP2,
    impliedProb: p2Implied, edge: p2Edge, status: p2Status,
    kellyStakeUnits: p2Status === 'APOSTAR' ? p2Kelly.units : 0,
    kellyStakePercent: p2Status === 'APOSTAR' ? p2Kelly.percent : 0,
    isOutlierOdd: p2HasOutlier, usedConsensusForStake: p2HasOutlier,
    outlierWarning: p2HasOutlier ? `Cuota Atípica detectada. Stake calculado con consenso.` : undefined,
    satisfiesActiveProfile: p2Eval.satisfies, profileFailureReasons: p2Eval.failureReasons,
    isEdgeOutOfRange: p2Edge > MAX_VALID_EDGE_PERCENT,
    pinnacleFairOdd: 0, pinnacleEdge: 0, beatsPinnacleFair: false, isDoubleSignal: false,
  };

  const pinQuote = safeBookies.find((b) => b.key === 'pinnacle') || {
    key: 'pinnacle', name: 'Pinnacle',
    p1: Math.round((1 / ((p1AppProb / 100) * 1.024)) * 100) / 100,
    p2: Math.round((1 / ((p2AppProb / 100) * 1.024)) * 100) / 100,
  };
  const b365Quote = safeBookies.find((b) => b.key === 'bet365') || safeBookies[Math.min(1, safeBookies.length - 1)];

  const pinRawMargin = (1 / pinQuote.p1) + (1 / pinQuote.p2);
  const pinVigPercent = Math.max(0.5, Math.round((pinRawMargin - 1) * 1000) / 10);
  const fairProbP1 = ((1 / pinQuote.p1) / pinRawMargin) * 100;
  const fairProbP2 = ((1 / pinQuote.p2) / pinRawMargin) * 100;
  const fairOddP1 = Math.round((100 / fairProbP1) * 100) / 100;
  const fairOddP2 = Math.round((100 / fairProbP2) * 100) / 100;

  const beatPinnacleP1 = p1BestOdd > fairOddP1;
  const beatPinnacleP2 = p2BestOdd > fairOddP2;
  const pinnacleEdgeP1 = Math.round(((p1BestOdd / fairOddP1 - 1) * 100) * 10) / 10;
  const pinnacleEdgeP2 = Math.round(((p2BestOdd / fairOddP2 - 1) * 100) * 10) / 10;

  bestOptionP1.pinnacleFairOdd = fairOddP1;
  bestOptionP1.pinnacleEdge = pinnacleEdgeP1;
  bestOptionP1.beatsPinnacleFair = beatPinnacleP1;
  bestOptionP1.isDoubleSignal = p1Status === 'APOSTAR' && beatPinnacleP1;

  bestOptionP2.pinnacleFairOdd = fairOddP2;
  bestOptionP2.pinnacleEdge = pinnacleEdgeP2;
  bestOptionP2.beatsPinnacleFair = beatPinnacleP2;
  bestOptionP2.isDoubleSignal = p2Status === 'APOSTAR' && beatPinnacleP2;

  const pinnacleBenchmark: PinnacleBenchmark = {
    hasPinnacle: safeBookies.some((b) => b.key === 'pinnacle'),
    pinnacleP1: pinQuote.p1, pinnacleP2: pinQuote.p2, pinnacleVigPercent: pinVigPercent,
    fairOddP1, fairOddP2,
    fairProbP1: Math.round(fairProbP1 * 10) / 10, fairProbP2: Math.round(fairProbP2 * 10) / 10,
    beatPinnacleP1, beatPinnacleP2, pinnacleEdgeP1, pinnacleEdgeP2,
  };

  const effectiveDataQuality = match.aiPrediction?.dataQuality || match.dataQuality;
  if (match.status === 'finished' || effectiveDataQuality === 'estimated' || unresolvedDisagreement) {
    const reason =
      match.status === 'finished'
        ? 'Partido Finalizado'
        : unresolvedDisagreement
        ? 'Discrepancia extrema entre casas (>20%)'
        : 'Datos incompletos (sin ranking/historial real)';
    bestOptionP1.status = 'NO_APOSTAR'; bestOptionP1.kellyStakeUnits = 0; bestOptionP1.kellyStakePercent = 0;
    bestOptionP1.isDoubleSignal = false; bestOptionP1.satisfiesActiveProfile = false;
    bestOptionP1.profileFailureReasons = [reason];
    bestOptionP2.status = 'NO_APOSTAR'; bestOptionP2.kellyStakeUnits = 0; bestOptionP2.kellyStakePercent = 0;
    bestOptionP2.isDoubleSignal = false; bestOptionP2.satisfiesActiveProfile = false;
    bestOptionP2.profileFailureReasons = [reason];
  } else if (shadowGate.isLocked) {
    // Bloqueo duro de Modo Sombra: impide señales reales APOSTAR/DUDOSO y fuerza stake real = 0
    // hasta superar >=50 apuestas liquidadas con ROI positivo, preservando isShadowCandidate para registro simulado.
    for (const opt of [bestOptionP1, bestOptionP2]) {
      if (opt.status === 'APOSTAR') {
        opt.isShadowCandidate = true;
        opt.shadowKellyStakeUnits = opt.kellyStakeUnits;
        opt.shadowKellyStakePercent = opt.kellyStakePercent;
        opt.shadowLockedReason = shadowGate.reason;
        opt.status = 'NO_APOSTAR';
        opt.kellyStakeUnits = 0;
        opt.kellyStakePercent = 0;
        opt.isDoubleSignal = false;
        opt.satisfiesActiveProfile = false;
        opt.profileFailureReasons = [shadowGate.reason, ...(opt.profileFailureReasons || [])];
      } else if (opt.status === 'DUDOSO') {
        opt.shadowLockedReason = shadowGate.reason;
        opt.status = 'NO_APOSTAR';
        opt.kellyStakeUnits = 0;
        opt.kellyStakePercent = 0;
        opt.isDoubleSignal = false;
        opt.satisfiesActiveProfile = false;
        opt.profileFailureReasons = [shadowGate.reason, ...(opt.profileFailureReasons || [])];
      }
    }
  }

  let recommendedPick: PlayerBetOption | null = null;
  if (bestOptionP1.isDoubleSignal && !bestOptionP2.isDoubleSignal) recommendedPick = bestOptionP1;
  else if (!bestOptionP1.isDoubleSignal && bestOptionP2.isDoubleSignal) recommendedPick = bestOptionP2;
  else if (bestOptionP1.status === 'APOSTAR' && bestOptionP2.status === 'APOSTAR') recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;
  else if (bestOptionP1.status === 'APOSTAR') recommendedPick = bestOptionP1;
  else if (bestOptionP2.status === 'APOSTAR') recommendedPick = bestOptionP2;
  else if (bestOptionP1.status === 'DUDOSO' || bestOptionP2.status === 'DUDOSO') recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;
  else recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;

  return {
    matchId: match.id, tournament: match.tournament,
    player1Name: match.player1.name, player2Name: match.player2.name,
    availableBookmakers: safeBookies, consensus,
    pinnacle: { p1: pinQuote.p1, p2: pinQuote.p2 },
    bet365: { p1: b365Quote.p1, p2: b365Quote.p2 },
    pinnacleBenchmark, bestOptionP1, bestOptionP2, recommendedPick,
    isLiveApi: true,
    oddsSource: 'the_odds_api',
    sourceLabel,
    updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    requestsRemaining: quotaInfo?.remaining ?? null, requestsUsed: quotaInfo?.used ?? null,
    shadowGate,
  };
}

let oddsMemoryCache: {
  timestamp: number;
  data: Map<string, MatchOddsComparison>;
  quotaInfo?: { remaining: number | null; used: number | null };
  blockedReason?: string;
  cacheKey?: string;
} = { timestamp: 0, data: new Map() };

export async function getOddsWithFallback(
  matches: TennisMatch[],
  options: GetOddsWithFallbackOptions = {}
): Promise<Map<string, MatchOddsComparison>> {
  return resolveOddsWithFallbackCascade(matches, options);
}

export async function getOddsForMatches(
  matches: TennisMatch[],
  bankroll: number = DEFAULT_BANKROLL,
  forceRefresh: boolean = false,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds,
  shadowBets?: ShadowBet[]
): Promise<Map<string, MatchOddsComparison>> {
  return resolveOddsWithFallbackCascade(matches, {
    bankroll,
    forceRefresh,
    riskSettings,
    semaphoreThresholds,
    shadowBets,
  });
}

export async function resolveOddsWithFallbackCascade(
  matches: TennisMatch[],
  options: GetOddsWithFallbackOptions = {}
): Promise<Map<string, MatchOddsComparison>> {
  const bankroll = options.bankroll ?? DEFAULT_BANKROLL;
  const forceRefresh = options.forceRefresh ?? false;
  const riskSettings = options.riskSettings;
  const semaphoreThresholds = options.semaphoreThresholds;
  const approxMargin = options.approxMargin ?? DEFAULT_APPROX_MARGIN;
  const shadowBets = options.shadowBets;
  const shadowGate = evaluateShadowGate(shadowBets);

  const now = Date.now();
  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);
  const userApiKey = options.apiKey !== undefined ? options.apiKey : getSavedOddsApiKey();
  const settingsKey = JSON.stringify({
    r: currentRisk,
    s: currentSemaphore,
    b: bankroll,
    k: userApiKey.slice(0, 8),
    m: approxMargin,
    sg: `${shadowGate.isLocked ? 'L' : 'U'}_${shadowGate.settledCount}`,
  });

  if (
    !forceRefresh &&
    !options.skipPrimaryFetch &&
    !options.primaryEvents &&
    oddsMemoryCache.data.size > 0 &&
    now - oddsMemoryCache.timestamp < CLIENT_CACHE_TTL_MS &&
    oddsMemoryCache.cacheKey === settingsKey &&
    matches.every((m) => oddsMemoryCache.data.has(m.id))
  ) {
    return oddsMemoryCache.data;
  }

  let hasClientCacheHit = false;
  let cachedEvents: any[] = [];
  let cachedQuota: { remaining: number | null; used: number | null } | undefined;
  let cachedBlockedReason: string | undefined;

  if (!forceRefresh && !options.skipPrimaryFetch && !options.primaryEvents && typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem(ODDS_CACHE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.timestamp && now - parsed.timestamp < CLIENT_CACHE_TTL_MS && (parsed.apiKeyTag || '') === userApiKey.slice(0, 8)) {
          hasClientCacheHit = true;
          cachedEvents = Array.isArray(parsed.events) ? parsed.events : [];
          cachedQuota = parsed.quota;
          cachedBlockedReason = parsed.blockedReason;
        }
      }
    } catch { }
  }

  let externalEvents: any[] = options.primaryEvents ?? cachedEvents;
  let quotaInfo = options.primaryQuota ?? cachedQuota;
  let blockedReason = options.primaryBlockedReason ?? cachedBlockedReason;

  if (!options.skipPrimaryFetch && !options.primaryEvents && !hasClientCacheHit && userApiKey) {
    let backendResponded = false;
    try {
      const params = new URLSearchParams();
      params.set('apiKey', userApiKey);
      if (forceRefresh) params.set('force', '1');
      const url = `/api/tennis/odds?${params.toString()}`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (data && data.success !== false) {
          backendResponded = true;
          externalEvents = Array.isArray(data.events) ? data.events : [];
          blockedReason = data.blockedReason || undefined;
          quotaInfo = {
            remaining:
              data.requestsRemaining !== null && data.requestsRemaining !== undefined
                ? parseInt(String(data.requestsRemaining), 10)
                : null,
            used:
              data.requestsUsed !== null && data.requestsUsed !== undefined
                ? parseInt(String(data.requestsUsed), 10)
                : null,
          };
          if (typeof localStorage !== 'undefined') {
            try {
              localStorage.setItem(
                ODDS_CACHE_STORAGE_KEY,
                JSON.stringify({
                  timestamp: now,
                  apiKeyTag: userApiKey.slice(0, 8),
                  events: externalEvents,
                  quota: quotaInfo,
                  blockedReason,
                })
              );
            } catch { }
          }
        }
      }
    } catch { }

    // Only fall back to direct browser call if /api/tennis/odds failed to respond at all (e.g. static hosting)
    if (!backendResponded) {
      try {
        const sportsRes = await fetch(`https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(userApiKey)}`).catch(() => null);
        const events: any[] = [];
        let remaining: number | null = null;
        let used: number | null = null;
        let directBlocked: string | undefined;

        if (sportsRes) {
          const sr = sportsRes.headers.get('x-requests-remaining');
          const su = sportsRes.headers.get('x-requests-used');
          if (sr !== null && sr !== '') remaining = parseInt(sr, 10);
          if (su !== null && su !== '') used = parseInt(su, 10);

          if (!sportsRes.ok) {
            if (sportsRes.status === 401 || sportsRes.status === 402 || sportsRes.status === 429) {
              directBlocked = `Límite/cuota o clave inválida en The Odds API (HTTP ${sportsRes.status}).`;
            }
          } else {
            const sportsData = await sportsRes.json();
            const activeTennisKeys = Array.isArray(sportsData)
              ? sportsData
                  .filter((sport: any) => sport.group === 'Tennis' && sport.active && !sport.has_outrights)
                  .map((sport: any) => sport.key)
              : [];

            if (activeTennisKeys.length > 0) {
              const fetchPromises = activeTennisKeys.map((key: string) =>
                fetch(`https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(userApiKey)}&regions=eu,us,uk&markets=h2h`).catch(() => null)
              );
              const results = await Promise.all(fetchPromises);
              for (const rRes of results) {
                if (!rRes) continue;
                const r = rRes.headers.get('x-requests-remaining');
                const u = rRes.headers.get('x-requests-used');
                if (r !== null && r !== '') remaining = parseInt(r, 10);
                if (u !== null && u !== '') used = parseInt(u, 10);
                if (rRes.ok) {
                  const data = await rRes.json();
                  if (Array.isArray(data)) events.push(...data);
                } else if (rRes.status === 401 || rRes.status === 402 || rRes.status === 429) {
                  directBlocked = `Límite/cuota o clave inválida en The Odds API (HTTP ${rRes.status}).`;
                  break;
                }
              }
            }
          }
        }

        externalEvents = events;
        quotaInfo = { remaining, used };
        blockedReason = directBlocked;
        if (typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem(
              ODDS_CACHE_STORAGE_KEY,
              JSON.stringify({
                timestamp: now,
                apiKeyTag: userApiKey.slice(0, 8),
                events: externalEvents,
                quota: quotaInfo,
                blockedReason,
              })
            );
          } catch { }
        }
      } catch { }
    }
  } else if (!userApiKey && !options.primaryBlockedReason) {
    blockedReason = 'Sin API Key de The Odds API configurada';
  }

  // Pass 1: Match against The Odds API
  const result = new Map<string, MatchOddsComparison>();
  const unmatchedForFallback1: TennisMatch[] = [];

  for (const match of matches) {
    const p1Name = match.player1.name;
    const p2Name = match.player2.name;
    let matchedEvent: any = null;

    if (externalEvents.length > 0) {
      matchedEvent = externalEvents.find((evt) => {
        const h = evt.home_team || '';
        const a = evt.away_team || '';
        return (nameMatches(h, p1Name) && nameMatches(a, p2Name)) || (nameMatches(h, p2Name) && nameMatches(a, p1Name));
      });
    }

    const availableBookmakers: BookmakerDetail[] = [];
    if (matchedEvent && Array.isArray(matchedEvent.bookmakers)) {
      for (const b of matchedEvent.bookmakers) {
        const key = (b.key || '').toLowerCase();
        const market = b.markets?.find((m: any) => m.key === 'h2h');
        if (!market || !Array.isArray(market.outcomes)) continue;
        // Descartar líneas sin actualización reciente (>6h)
        if (!isBookmakerQuoteFresh(market.last_update || b.last_update, now)) continue;
        let o1 = 0, o2 = 0;
        for (const out of market.outcomes) {
          if (nameMatches(out.name, p1Name)) o1 = out.price;
          else if (nameMatches(out.name, p2Name)) o2 = out.price;
        }
        if (o1 > 1.01 && o2 > 1.01) {
          const displayName = BOOKMAKER_DISPLAY_NAMES[key] || b.title || key;
          availableBookmakers.push({ key, name: displayName, p1: o1, p2: o2 });
        }
      }
    }

    if (availableBookmakers.length > 0) {
      const comparison = buildMatchOddsComparison(
        match,
        availableBookmakers,
        true,
        `The Odds API (${availableBookmakers.length} casas)`,
        bankroll,
        quotaInfo,
        currentRisk,
        currentSemaphore,
        blockedReason,
        'the_odds_api',
        shadowBets
      );
      result.set(match.id, comparison);
    } else {
      unmatchedForFallback1.push(match);
    }
  }

  // Pass 2: Fallback 1 (Polymarket Gamma API) for unmatched matches
  const unmatchedForFallback2: TennisMatch[] = [];
  if (unmatchedForFallback1.length > 0) {
    const fb1Events: FallbackMatchEvent[] = await fetchFallback1PolymarketOdds(forceRefresh).catch(() => []);
    for (const match of unmatchedForFallback1) {
      const fb1Bookies = extractBookmakersFromFallbackEvents(match, fb1Events);
      if (fb1Bookies.length > 0) {
        result.set(
          match.id,
          buildMatchOddsComparison(
            match,
            fb1Bookies,
            false,
            'Polymarket (Respaldo)',
            bankroll,
            quotaInfo,
            currentRisk,
            currentSemaphore,
            blockedReason,
            'fallback_1',
            shadowBets
          )
        );
      } else {
        unmatchedForFallback2.push(match);
      }
    }
  }

  // Pass 3: Fallback 2 (Bet Better Open Model API) for remaining matches
  const unmatchedForModelApprox: TennisMatch[] = [];
  if (unmatchedForFallback2.length > 0) {
    const fb2Events: FallbackMatchEvent[] = await fetchFallback2BetBetterOdds(forceRefresh).catch(() => []);
    for (const match of unmatchedForFallback2) {
      const fb2Bookies = extractBookmakersFromFallbackEvents(match, fb2Events);
      if (fb2Bookies.length > 0) {
        result.set(
          match.id,
          buildMatchOddsComparison(
            match,
            fb2Bookies,
            false,
            'Bet Better (Respaldo)',
            bankroll,
            quotaInfo,
            currentRisk,
            currentSemaphore,
            blockedReason,
            'fallback_2',
            shadowBets
          )
        );
      } else {
        unmatchedForModelApprox.push(match);
      }
    }
  }

  // Pass 4: Internal model_approx (1 / winProbability with margin) so every match remains operable
  for (const match of unmatchedForModelApprox) {
    const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
    const p1Prob = isP1Favored ? match.aiPrediction.winProbability : 100 - match.aiPrediction.winProbability;
    const approx = computeModelApproxOdds(p1Prob, approxMargin);

    result.set(
      match.id,
      buildMatchOddsComparison(
        match,
        [{ key: 'model_approx', name: 'Cuota estimada', p1: approx.p1Odd, p2: approx.p2Odd }],
        false,
        'Cuota estimada del modelo',
        bankroll,
        quotaInfo,
        currentRisk,
        currentSemaphore,
        blockedReason,
        'model_approx',
        shadowBets
      )
    );
  }

  if (!options.skipPrimaryFetch && !options.primaryEvents) {
    oddsMemoryCache = { timestamp: now, data: result, quotaInfo, blockedReason, cacheKey: settingsKey };
  }
  return result;
}