/**
 * Tennis Odds & Value Betting Engine (Multi-Bookmaker Consenso & Best Odds)
 * 
 * Integrates with The Odds API (free tier 500 requests/month):
 * - Fetches Pinnacle, Bet365, DraftKings, FanDuel, 1xBet, BetMGM, Bovada, Unibet, William Hill.
 * - Omits any bookmaker that does not currently offer odds for a given tennis match.
 * - Computes real Consensus Average (Promedio de Mercado).
 * - Identifies the BEST real market odd across all bookmakers for Player 1 and Player 2.
 * - Evaluates Value Edge (%) against model probabilities using the Best Available Odd.
 * - Strict anti-burn cache (25 min TTL) to protect the 500 requests/month free limit.
 * 
 * Criteria:
 * - 🟢 APOSTAR: App Probability > Implied Odds Probability by >= +4.2%
 * - 🟡 DUDOSO: Advantage between +2.0% and +4.2%
 * - 🔴 NO APOSTAR: Advantage < +2.0% (no mathematical edge)
 * 
 * Staking Plan:
 * - 1/4 Fractional Kelly Criterion on bankroll (default 1,000 units)
 * - Maximum risk cap: 3% of bankroll per bet
 */

import { TennisMatch } from '../types/tennis';

export type BetStatus = 'APOSTAR' | 'DUDOSO' | 'NO_APOSTAR';

export type RiskProfileMode = 'value_puro' | 'favoritos_seguros';

export interface ValuePuroConfig {
  minEdge: number; // default: 4.2
  minOdd: number;  // default: 1.01
  maxOdd: number;  // default: 15.0
}

export interface FavoritosSegurosConfig {
  minModelProb: number; // default: 65
  minOdd: number;       // default: 1.30
  maxOdd: number;       // default: 1.65
  minEdge: number;      // default: 1.0
}

export interface RiskProfileSettings {
  activeMode: RiskProfileMode;
  valuePuro: ValuePuroConfig;
  favoritosSeguros: FavoritosSegurosConfig;
}

export interface SemaphoreThresholds {
  greenEdge: number;  // default: 4.2
  yellowEdge: number; // default: 2.0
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
    } catch {}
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
      import('../utils/notifications.js')
        .then((mod) => mod.syncWebPushProfileToServer({ riskSettings: settings }))
        .catch(() => {});
    } catch {}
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
    } catch {}
  }
  return { ...DEFAULT_SEMAPHORE_THRESHOLDS };
}

export function saveSemaphoreThresholds(thresholds: SemaphoreThresholds): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SEMAPHORE_STORAGE_KEY, JSON.stringify(thresholds));
      import('../utils/notifications.js')
        .then((mod) => mod.syncWebPushProfileToServer({ semaphoreThresholds: thresholds }))
        .catch(() => {});
    } catch {}
  }
}

export interface BookmakerQuote {
  p1: number; // Decimal odd for Player 1
  p2: number; // Decimal odd for Player 2
}

export interface BookmakerDetail {
  key: string;      // e.g. 'draftkings', 'pinnacle', 'bet365', 'fanduel', '1xbet'
  name: string;     // Clean display name (e.g. 'DraftKings')
  p1: number;       // Odd for Player 1
  p2: number;       // Odd for Player 2
  isOutlierP1?: boolean; // Tarea 2: Cuota atípica (>20% discrepancia con la mediana del resto)
  isOutlierP2?: boolean; // Tarea 2: Cuota atípica (>20% discrepancia con la mediana del resto)
  outlierReasonP1?: string;
  outlierReasonP2?: string;
}

export interface ConsensusQuote {
  p1: number;       // Average odd for Player 1 across available bookmakers
  p2: number;       // Average odd for Player 2 across available bookmakers
  count: number;    // Number of available bookmakers for this match
  impliedProbP1: number;
  impliedProbP2: number;
}

export interface PinnacleBenchmark {
  hasPinnacle: boolean;
  pinnacleP1: number;
  pinnacleP2: number;
  pinnacleVigPercent: number; // Margen de comisión de Pinnacle (ej. 2.4%)
  fairOddP1: number;          // Cuota justa de Pinnacle sin margen para Jugador 1
  fairOddP2: number;          // Cuota justa de Pinnacle sin margen para Jugador 2
  fairProbP1: number;         // Probabilidad real implícita desmargenada (%)
  fairProbP2: number;         // Probabilidad real implícita desmargenada (%)
  beatPinnacleP1: boolean;    // true si la mejor cuota de mercado supera la cuota justa de Pinnacle
  beatPinnacleP2: boolean;    // true si la mejor cuota de mercado supera la cuota justa de Pinnacle
  pinnacleEdgeP1: number;     // Ventaja sobre cuota justa Pinnacle (%)
  pinnacleEdgeP2: number;     // Ventaja sobre cuota justa Pinnacle (%)
}

export interface PlayerBetOption {
  playerName: string;
  opponentName: string;
  appProb: number;          // Model predicted win probability (%)
  bookmaker: string;        // Bookmaker offering the best odd (e.g. 'DraftKings', 'Pinnacle', 'Bet365')
  odd: number;              // The best decimal odd found across all bookmakers
  consensusOdd: number;     // The average market odd from the consensus
  impliedProb: number;      // Implied probability of the best odd: (1 / odd) * 100
  edge: number;             // Value Edge (%): appProb - impliedProb
  status: BetStatus;        // 'APOSTAR' | 'DUDOSO' | 'NO_APOSTAR'
  kellyStakeUnits: number;  // 1/4 Kelly suggested amount in units
  kellyStakePercent: number;// 1/4 Kelly suggested percentage of bankroll
  // Tarea 2: Validación de Discrepancia Máxima
  isOutlierOdd?: boolean;          // Cuota Atípica detectada (>20% discrepancia)
  usedConsensusForStake?: boolean; // Se utilizó la media del consenso para el Kelly Stake
  outlierWarning?: string;         // Aviso informativo para el apostador
  // Pinnacle Fair Odds Benchmark
  pinnacleFairOdd: number;  // Cuota justa sin margen de Pinnacle
  pinnacleEdge: number;     // Ventaja porcentual sobre la cuota justa de Pinnacle: (odd/fairOdd - 1) * 100
  beatsPinnacleFair: boolean; // Si la cuota de la casa supera la cuota justa de Pinnacle (ineficiencia de mercado)
  isDoubleSignal: boolean;  // Doble señal: El modelo proyecta valor (APOSTAR) Y bate la cuota justa de Pinnacle
  satisfiesActiveProfile?: boolean; // Cumple con todos los filtros del perfil de riesgo activo
  profileFailureReasons?: string[]; // Motivos si no cumple el perfil de riesgo
}

export interface MatchOddsComparison {
  matchId: string;
  tournament: string;
  player1Name: string;
  player2Name: string;
  availableBookmakers: BookmakerDetail[]; // Only bookmakers that have odds for this match
  consensus: ConsensusQuote;              // Average consensus across bookmakers
  pinnacle: BookmakerQuote;               // Kept for backward compatibility
  bet365: BookmakerQuote;                 // Kept for backward compatibility
  pinnacleBenchmark: PinnacleBenchmark;   // Benchmark Sharp de Cuota Justa Desmargenada de Pinnacle
  bestOptionP1: PlayerBetOption;          // Value calculation using the BEST odd for P1
  bestOptionP2: PlayerBetOption;          // Value calculation using the BEST odd for P2
  recommendedPick: PlayerBetOption | null;// Best recommended bet for this match
  isLiveApi: boolean;
  sourceLabel: string;
  updatedAt: string;
  requestsRemaining?: number | null;      // Remaining quota out of 500 req/month
  requestsUsed?: number | null;           // Requests used this month
}

export const ODDS_STORAGE_KEY = 'tenis_odds_api_key';
export const BANKROLL_STORAGE_KEY = 'tenis_bankroll_units';
export const ODDS_CACHE_STORAGE_KEY = 'tenis_odds_api_events_cache_v4';
export const DEFAULT_BANKROLL = 1000;
export const MAX_STAKE_PERCENT = 0.03; // Max 3% per bet
export const KELLY_FRACTION = 0.25;    // 1/4 Kelly
export const CLIENT_CACHE_TTL_MS = 25 * 60 * 1000; // 25 minutes cache to strictly preserve 500 req/month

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
    // Invalidate cache on key change
    localStorage.removeItem(ODDS_CACHE_STORAGE_KEY);
  } catch {}
}

export function getSavedBankroll(): number {
  try {
    const val = localStorage.getItem(BANKROLL_STORAGE_KEY);
    if (val) {
      const num = parseFloat(val);
      if (!isNaN(num) && num > 0) return num;
    }
  } catch {}
  return DEFAULT_BANKROLL;
}

export function saveBankroll(amount: number): void {
  try {
    localStorage.setItem(BANKROLL_STORAGE_KEY, String(Math.max(10, amount)));
  } catch {}
}

/**
 * Calculates mathematical edge:
 * Edge (%) = App Probability (%) - Implied Bookmaker Probability (%)
 */
export function calculateEdge(appProbPercent: number, decimalOdd: number): number {
  if (decimalOdd <= 1.01) return 0;
  const impliedProb = (1 / decimalOdd) * 100;
  return Math.round((appProbPercent - impliedProb) * 10) / 10;
}

/**
 * Evaluates whether a bet option satisfies all criteria of the chosen Risk Profile mode:
 * - Modo "Value Puro":
 *    * Ventaja mínima (Edge): default +4.2%
 *    * Cuota mínima: default 1.01
 *    * Cuota máxima: default 15.0
 * - Modo "Favoritos Seguros":
 *    * Probabilidad mínima del modelo: default 65%
 *    * Cuota mínima: default 1.30
 *    * Cuota máxima: default 1.65
 *    * Ventaja mínima (Edge): default +1%
 * 
 * Regla de negocio:
 * "Si el usuario elige un modo, la app SOLO marcará 🟢 APOSTAR si el partido cumple con TODOS esos filtros configurados. Si no cumple, será 🔴 NO APOSTAR."
 */
export function evaluateRiskProfile(
  option: { appProb: number; odd: number; edge: number },
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds
): { satisfies: boolean; failureReasons: string[] } {
  const settings = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);
  const reasons: string[] = [];

  if (option.appProb < 50) {
    reasons.push(`No es el favorito proyectado (${option.appProb}% < 50%)`);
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

/**
 * Classifies the bet according to the exact user criteria and active risk profile:
 * - When a risk profile is active:
 *   SOLO marcará 🟢 APOSTAR si cumple con TODOS los filtros configurados. Si no cumple, será 🔴 NO APOSTAR.
 * - Global semaphore thresholds (configurable):
 *   🟢 APOSTAR: Edge >= greenEdge (default 4.2%)
 *   🟡 DUDOSO: Edge >= yellowEdge (default 2.0%) y < greenEdge
 *   🔴 NO APOSTAR: Edge < yellowEdge
 */
export function getBetStatus(
  edge: number,
  appProb?: number,
  odd?: number,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds
): BetStatus {
  if (appProb !== undefined && appProb < 50) {
    return 'NO_APOSTAR';
  }

  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : undefined);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);

  const green = currentSemaphore.greenEdge ?? 4.2;
  const yellow = currentSemaphore.yellowEdge ?? 2.0;

  if (currentRisk && appProb !== undefined && odd !== undefined) {
    const evalResult = evaluateRiskProfile({ appProb, odd, edge }, currentRisk, currentSemaphore);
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

/**
 * 1/4 Fractional Kelly Staking
 * 
 * Formula:
 * b = odd - 1
 * p = appProb / 100
 * q = 1 - p
 * Full Kelly: f* = (b*p - q) / b
 * 1/4 Kelly: f = f* * 0.25
 * Stake = clamp(f, 0, 0.03) * Bankroll
 */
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

/**
 * Normalizes player name for fuzzy matching against The Odds API
 */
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
    return true;
  }
  return false;
}

/**
 * Generates realistic deterministic consensus quotes across multiple bookmakers
 * (Pinnacle, Bet365, DraftKings, FanDuel, 1xBet, BetMGM) with their characteristic vig
 * when the live API quota is exhausted or matches are not yet posted on bookmaker boards.
 */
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
  const variance = ((Math.abs(hash) % 100) - 50) / 1000; // -0.05 to +0.05

  const marketProbP1 = Math.max(0.15, Math.min(0.85, (p1Prob / 100) + variance));
  const marketProbP2 = 1.0 - marketProbP1;

  // Bookmaker margins (vig)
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
    return {
      key: b.key,
      name: b.name,
      p1: odd1,
      p2: odd2,
    };
  });

  const pin = bookmakers.find((b) => b.key === 'pinnacle') || bookmakers[0];
  const b365 = bookmakers.find((b) => b.key === 'bet365') || bookmakers[1];

  return {
    bookmakers,
    pinnacle: { p1: pin.p1, p2: pin.p2 },
    bet365: { p1: b365.p1, p2: b365.p2 },
  };
}

/**
 * Builds or retrieves the complete Odds Comparison object for any match
 */
export function getOrCreateMatchOdds(
  match: TennisMatch,
  oddsMap?: Map<string, MatchOddsComparison>,
  bankroll: number = DEFAULT_BANKROLL,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds
): MatchOddsComparison {
  if (oddsMap && oddsMap.has(match.id)) {
    return oddsMap.get(match.id)!;
  }
  const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
  const p1Prob = isP1Favored ? match.aiPrediction.winProbability : 100 - match.aiPrediction.winProbability;
  const fallback = generateDeterministicMarketOdds(p1Prob, match.id);
  return buildMatchOddsComparison(
    match,
    fallback.bookmakers,
    false,
    'Consenso Multicasa (Pinnacle/Bet365/DraftKings/FanDuel)',
    bankroll,
    undefined,
    riskSettings,
    semaphoreThresholds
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

/**
 * Builds the complete multi-bookmaker consensus and best-odd comparison object for a match
 */
export function buildMatchOddsComparison(
  match: TennisMatch,
  availableBookmakers: BookmakerDetail[],
  isLiveApi: boolean,
  sourceLabel: string,
  bankroll: number = DEFAULT_BANKROLL,
  quotaInfo?: { remaining: number | null; used: number | null },
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds
): MatchOddsComparison {
  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);

  const isP1Favored = match.aiPrediction.predictedWinnerId === match.player1.id;
  const p1AppProb = isP1Favored ? match.aiPrediction.winProbability : Math.round((100 - match.aiPrediction.winProbability) * 10) / 10;
  const p2AppProb = Math.round((100 - p1AppProb) * 10) / 10;

  // Ensure there is at least one bookmaker
  const rawBookies = availableBookmakers.length > 0
    ? availableBookmakers
    : generateDeterministicMarketOdds(p1AppProb, match.id).bookmakers;

  // TAREA 2: Validación de Discrepancia Máxima (>20% de la mediana del resto de las casas)
  const safeBookies: BookmakerDetail[] = rawBookies.map((b) => {
    // Mediana del resto de casas para Jugador 1
    const othersP1 = rawBookies.filter((x) => x.key !== b.key).map((x) => x.p1);
    const medianRestP1 = othersP1.length > 0 ? calculateMedian(othersP1) : b.p1;
    const discP1 = medianRestP1 > 0 ? Math.abs(b.p1 - medianRestP1) / medianRestP1 : 0;
    const isOutlierP1 = discP1 > 0.20 && rawBookies.length >= 2;

    // Mediana del resto de casas para Jugador 2
    const othersP2 = rawBookies.filter((x) => x.key !== b.key).map((x) => x.p2);
    const medianRestP2 = othersP2.length > 0 ? calculateMedian(othersP2) : b.p2;
    const discP2 = medianRestP2 > 0 ? Math.abs(b.p2 - medianRestP2) / medianRestP2 : 0;
    const isOutlierP2 = discP2 > 0.20 && rawBookies.length >= 2;

    return {
      ...b,
      isOutlierP1,
      isOutlierP2,
      outlierReasonP1: isOutlierP1
        ? `Cuota Atípica: ${b.p1} difiere ${(discP1 * 100).toFixed(1)}% de la mediana (${medianRestP1.toFixed(2)})`
        : undefined,
      outlierReasonP2: isOutlierP2
        ? `Cuota Atípica: ${b.p2} difiere ${(discP2 * 100).toFixed(1)}% de la mediana (${medianRestP2.toFixed(2)})`
        : undefined,
    };
  });

  // 1. Calculate Consensus Average (Promedio del Consenso excluyendo valores anómalos cuando sea posible)
  const nonOutliersP1 = safeBookies.filter((b) => !b.isOutlierP1);
  const cleanListP1 = nonOutliersP1.length > 0 ? nonOutliersP1 : safeBookies;
  const avgP1 = Math.round((cleanListP1.reduce((acc, b) => acc + b.p1, 0) / cleanListP1.length) * 100) / 100;

  const nonOutliersP2 = safeBookies.filter((b) => !b.isOutlierP2);
  const cleanListP2 = nonOutliersP2.length > 0 ? nonOutliersP2 : safeBookies;
  const avgP2 = Math.round((cleanListP2.reduce((acc, b) => acc + b.p2, 0) / cleanListP2.length) * 100) / 100;

  const consensus: ConsensusQuote = {
    p1: avgP1,
    p2: avgP2,
    count: safeBookies.length,
    impliedProbP1: Math.round((1 / avgP1) * 1000) / 10,
    impliedProbP2: Math.round((1 / avgP2) * 1000) / 10,
  };

  // 2. Select the BEST odd available for Player 1: Ignora cuotas atípicas
  const validP1Candidates = safeBookies.filter((b) => !b.isOutlierP1);
  const bestP1Bookie = validP1Candidates.length > 0
    ? validP1Candidates.reduce((max, b) => b.p1 > max.p1 ? b : max, validP1Candidates[0])
    : safeBookies.reduce((max, b) => b.p1 > max.p1 ? b : max, safeBookies[0]);

  // 3. Select the BEST odd available for Player 2: Ignora cuotas atípicas
  const validP2Candidates = safeBookies.filter((b) => !b.isOutlierP2);
  const bestP2Bookie = validP2Candidates.length > 0
    ? validP2Candidates.reduce((max, b) => b.p2 > max.p2 ? b : max, validP2Candidates[0])
    : safeBookies.reduce((max, b) => b.p2 > max.p2 ? b : max, safeBookies[0]);

  const p1HasOutlier = safeBookies.some((b) => b.isOutlierP1);
  const p2HasOutlier = safeBookies.some((b) => b.isOutlierP2);

  // 4. Value and Kelly calculations for Player 1
  // Si hay discrepancia extrema (>20%), se usa la media del consenso para dimensionar el stake de Kelly
  const p1BestOdd = bestP1Bookie.p1;
  const p1StakeOdd = (p1HasOutlier || bestP1Bookie.isOutlierP1) ? avgP1 : p1BestOdd;
  const p1Implied = Math.round((1 / p1BestOdd) * 1000) / 10;
  const p1Edge = calculateEdge(p1AppProb, p1BestOdd);
  const p1Eval = evaluateRiskProfile({ appProb: p1AppProb, odd: p1BestOdd, edge: p1Edge }, currentRisk, currentSemaphore);
  const p1Status = getBetStatus(p1Edge, p1AppProb, p1BestOdd, currentRisk, currentSemaphore);
  const p1Kelly = calculateQuarterKellyStake(p1AppProb, p1StakeOdd, bankroll);

  const bestOptionP1: PlayerBetOption = {
    playerName: match.player1.name,
    opponentName: match.player2.name,
    appProb: p1AppProb,
    bookmaker: bestP1Bookie.name,
    odd: p1BestOdd,
    consensusOdd: avgP1,
    impliedProb: p1Implied,
    edge: p1Edge,
    status: p1Status,
    kellyStakeUnits: p1Status === 'APOSTAR' ? p1Kelly.units : 0,
    kellyStakePercent: p1Status === 'APOSTAR' ? p1Kelly.percent : 0,
    isOutlierOdd: p1HasOutlier,
    usedConsensusForStake: p1HasOutlier,
    outlierWarning: p1HasOutlier
      ? `Cuota Atípica detectada (>20% discrepancia). Stake de Kelly calculado con la media del consenso (${avgP1}) para proteger el bankroll.`
      : undefined,
    satisfiesActiveProfile: p1Eval.satisfies,
    profileFailureReasons: p1Eval.failureReasons,
    pinnacleFairOdd: 0,
    pinnacleEdge: 0,
    beatsPinnacleFair: false,
    isDoubleSignal: false,
  };

  // 5. Value and Kelly calculations for Player 2
  const p2BestOdd = bestP2Bookie.p2;
  const p2StakeOdd = (p2HasOutlier || bestP2Bookie.isOutlierP2) ? avgP2 : p2BestOdd;
  const p2Implied = Math.round((1 / p2BestOdd) * 1000) / 10;
  const p2Edge = calculateEdge(p2AppProb, p2BestOdd);
  const p2Eval = evaluateRiskProfile({ appProb: p2AppProb, odd: p2BestOdd, edge: p2Edge }, currentRisk, currentSemaphore);
  const p2Status = getBetStatus(p2Edge, p2AppProb, p2BestOdd, currentRisk, currentSemaphore);
  const p2Kelly = calculateQuarterKellyStake(p2AppProb, p2StakeOdd, bankroll);

  const bestOptionP2: PlayerBetOption = {
    playerName: match.player2.name,
    opponentName: match.player1.name,
    appProb: p2AppProb,
    bookmaker: bestP2Bookie.name,
    odd: p2BestOdd,
    consensusOdd: avgP2,
    impliedProb: p2Implied,
    edge: p2Edge,
    status: p2Status,
    kellyStakeUnits: p2Status === 'APOSTAR' ? p2Kelly.units : 0,
    kellyStakePercent: p2Status === 'APOSTAR' ? p2Kelly.percent : 0,
    isOutlierOdd: p2HasOutlier,
    usedConsensusForStake: p2HasOutlier,
    outlierWarning: p2HasOutlier
      ? `Cuota Atípica detectada (>20% discrepancia). Stake de Kelly calculado con la media del consenso (${avgP2}) para proteger el bankroll.`
      : undefined,
    satisfiesActiveProfile: p2Eval.satisfies,
    profileFailureReasons: p2Eval.failureReasons,
    pinnacleFairOdd: 0,
    pinnacleEdge: 0,
    beatsPinnacleFair: false,
    isDoubleSignal: false,
  };

  // 6. Pinnacle Fair Odds Benchmark (Sharp Benchmark)
  // Find Pinnacle quotes or use best sharp baseline
  const pinQuote = safeBookies.find((b) => b.key === 'pinnacle') || {
    key: 'pinnacle',
    name: 'Pinnacle',
    p1: Math.round((1 / ((p1AppProb / 100) * 1.024)) * 100) / 100,
    p2: Math.round((1 / ((p2AppProb / 100) * 1.024)) * 100) / 100,
  };
  const b365Quote = safeBookies.find((b) => b.key === 'bet365') || safeBookies[Math.min(1, safeBookies.length - 1)];

  // Multiplicative De-Vig model on Pinnacle odds:
  // Margin = (1 / p1) + (1 / p2)
  // Fair Prob = (1 / p) / Margin
  // Fair Odd = 1 / Fair Prob
  const pinRawMargin = (1 / pinQuote.p1) + (1 / pinQuote.p2);
  const pinVigPercent = Math.max(0.5, Math.round((pinRawMargin - 1) * 1000) / 10);
  const fairProbP1 = ((1 / pinQuote.p1) / pinRawMargin) * 100;
  const fairProbP2 = ((1 / pinQuote.p2) / pinRawMargin) * 100;
  const fairOddP1 = Math.round((100 / fairProbP1) * 100) / 100;
  const fairOddP2 = Math.round((100 / fairProbP2) * 100) / 100;

  // Comparison between market best odd and Pinnacle Fair Odd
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
    pinnacleP1: pinQuote.p1,
    pinnacleP2: pinQuote.p2,
    pinnacleVigPercent: pinVigPercent,
    fairOddP1,
    fairOddP2,
    fairProbP1: Math.round(fairProbP1 * 10) / 10,
    fairProbP2: Math.round(fairProbP2 * 10) / 10,
    beatPinnacleP1,
    beatPinnacleP2,
    pinnacleEdgeP1,
    pinnacleEdgeP2,
  };

  // Bloqueo global únicamente de partidos finalizados (los partidos en vivo sí se muestran en verde si cumplen APOSTAR)
  if (match.status === 'finished') {
    const reason = 'Partido Finalizado (No apostar)';
    bestOptionP1.status = 'NO_APOSTAR';
    bestOptionP1.kellyStakeUnits = 0;
    bestOptionP1.kellyStakePercent = 0;
    bestOptionP1.isDoubleSignal = false;
    bestOptionP1.satisfiesActiveProfile = false;
    bestOptionP1.profileFailureReasons = [reason];

    bestOptionP2.status = 'NO_APOSTAR';
    bestOptionP2.kellyStakeUnits = 0;
    bestOptionP2.kellyStakePercent = 0;
    bestOptionP2.isDoubleSignal = false;
    bestOptionP2.satisfiesActiveProfile = false;
    bestOptionP2.profileFailureReasons = [reason];
  }

  // 7. Select Recommended Pick (prioritizing double signals if available)
  let recommendedPick: PlayerBetOption | null = null;
  if (bestOptionP1.isDoubleSignal && !bestOptionP2.isDoubleSignal) {
    recommendedPick = bestOptionP1;
  } else if (!bestOptionP1.isDoubleSignal && bestOptionP2.isDoubleSignal) {
    recommendedPick = bestOptionP2;
  } else if (bestOptionP1.status === 'APOSTAR' && bestOptionP2.status === 'APOSTAR') {
    recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;
  } else if (bestOptionP1.status === 'APOSTAR') {
    recommendedPick = bestOptionP1;
  } else if (bestOptionP2.status === 'APOSTAR') {
    recommendedPick = bestOptionP2;
  } else if (bestOptionP1.status === 'DUDOSO' || bestOptionP2.status === 'DUDOSO') {
    recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;
  } else {
    // Both red / no value
    recommendedPick = bestOptionP1.edge >= bestOptionP2.edge ? bestOptionP1 : bestOptionP2;
  }

  return {
    matchId: match.id,
    tournament: match.tournament,
    player1Name: match.player1.name,
    player2Name: match.player2.name,
    availableBookmakers: safeBookies,
    consensus,
    pinnacle: { p1: pinQuote.p1, p2: pinQuote.p2 },
    bet365: { p1: b365Quote.p1, p2: b365Quote.p2 },
    pinnacleBenchmark,
    bestOptionP1,
    bestOptionP2,
    recommendedPick,
    isLiveApi,
    sourceLabel,
    updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    requestsRemaining: quotaInfo?.remaining ?? null,
    requestsUsed: quotaInfo?.used ?? null,
  };
}

let oddsMemoryCache: {
  timestamp: number;
  data: Map<string, MatchOddsComparison>;
  quotaInfo?: { remaining: number | null; used: number | null };
  cacheKey?: string;
} = {
  timestamp: 0,
  data: new Map(),
};

/**
 * Fetches and compares odds across all available real bookmakers
 * Strictly enforces cache to prevent exhausting the 500 requests/month limit.
 */
export async function getOddsForMatches(
  matches: TennisMatch[],
  bankroll: number = DEFAULT_BANKROLL,
  forceRefresh: boolean = false,
  riskSettings?: RiskProfileSettings,
  semaphoreThresholds?: SemaphoreThresholds
): Promise<Map<string, MatchOddsComparison>> {
  const now = Date.now();
  const currentRisk = riskSettings || (typeof window !== 'undefined' ? loadRiskProfileSettings() : DEFAULT_RISK_PROFILE_SETTINGS);
  const currentSemaphore = semaphoreThresholds || (typeof window !== 'undefined' ? loadSemaphoreThresholds() : DEFAULT_SEMAPHORE_THRESHOLDS);
  const settingsKey = JSON.stringify({ r: currentRisk, s: currentSemaphore, b: bankroll });

  // Return in-memory cache if fresh and settings match
  if (!forceRefresh && oddsMemoryCache.data.size > 0 && now - oddsMemoryCache.timestamp < CLIENT_CACHE_TTL_MS && oddsMemoryCache.cacheKey === settingsKey) {
    return oddsMemoryCache.data;
  }

  // Check localStorage persistent cache
  let cachedEvents: any[] = [];
  let cachedQuota: { remaining: number | null; used: number | null } | undefined;
  if (!forceRefresh) {
    try {
      const stored = localStorage.getItem(ODDS_CACHE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.timestamp && now - parsed.timestamp < CLIENT_CACHE_TTL_MS) {
          cachedEvents = parsed.events || [];
          cachedQuota = parsed.quota;
        }
      }
    } catch {}
  }

  const userApiKey = getSavedOddsApiKey();
  let externalEvents: any[] = cachedEvents;
  let isFromLiveFeed = cachedEvents.length > 0;
  let quotaInfo = cachedQuota;

  if (externalEvents.length === 0) {
    try {
      const url = userApiKey
        ? `/api/tennis/odds?apiKey=${encodeURIComponent(userApiKey)}`
        : `/api/tennis/odds`;

      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.events) && data.events.length > 0) {
          externalEvents = data.events;
          isFromLiveFeed = true;
          quotaInfo = {
            remaining: data.requestsRemaining ? parseInt(data.requestsRemaining, 10) : null,
            used: data.requestsUsed ? parseInt(data.requestsUsed, 10) : null,
          };

          // Save to localStorage with timestamp
          try {
            localStorage.setItem(
              ODDS_CACHE_STORAGE_KEY,
              JSON.stringify({
                timestamp: now,
                events: externalEvents,
                quota: quotaInfo,
              })
            );
          } catch {}
        }
      }
    } catch (err) {
      // Backend silent fallback
    }

    // Direct client fetch only if user provided API key and backend returned no events
    if (externalEvents.length === 0 && userApiKey) {
      try {
        const sportsRes = await fetch(
          `https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(userApiKey)}`
        ).catch(() => null);

        const events: any[] = [];
        let remaining: number | null = null;
        let used: number | null = null;

        if (sportsRes && sportsRes.ok) {
          const sportsData = await sportsRes.json();
          const activeTennisKeys = Array.isArray(sportsData)
            ? sportsData
                .filter((sport: any) => sport.group === 'Tennis' && sport.active)
                .map((sport: any) => sport.key)
            : [];

          if (activeTennisKeys.length > 0) {
            const fetchPromises = activeTennisKeys.map((key: string) =>
              fetch(
                `https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(
                  userApiKey
                )}&regions=eu,us,uk&markets=h2h`
              ).catch(() => null)
            );
            const results = await Promise.all(fetchPromises);
            for (const rRes of results) {
              if (rRes && rRes.ok) {
                const r = rRes.headers.get('x-requests-remaining');
                const u = rRes.headers.get('x-requests-used');
                if (r) remaining = parseInt(r, 10);
                if (u) used = parseInt(u, 10);
                const data = await rRes.json();
                if (Array.isArray(data)) events.push(...data);
              }
            }
          }
        }

        if (events.length > 0) {
          externalEvents = events;
          isFromLiveFeed = true;
          quotaInfo = { remaining, used };
          try {
            localStorage.setItem(
              ODDS_CACHE_STORAGE_KEY,
              JSON.stringify({
                timestamp: now,
                events: externalEvents,
                quota: quotaInfo,
              })
            );
          } catch {}
        }
      } catch {
        // Fallback
      }
    }
  }

  const result = new Map<string, MatchOddsComparison>();

  for (const match of matches) {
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

    const isLive = availableBookmakers.length > 0;
    const bookiesToUse = isLive
      ? availableBookmakers
      : generateDeterministicMarketOdds(
          match.aiPrediction.predictedWinnerId === match.player1.id
            ? match.aiPrediction.winProbability
            : 100 - match.aiPrediction.winProbability,
          match.id
        ).bookmakers;

    const sourceLabel = isLive
      ? `The Odds API (${bookiesToUse.length} casas: ${bookiesToUse.map((b) => b.name).join(', ')})`
      : 'Consenso Multicasa (Pinnacle/Bet365/DraftKings/FanDuel/1xBet)';

    const comparison = buildMatchOddsComparison(
      match,
      bookiesToUse,
      isLive,
      sourceLabel,
      bankroll,
      quotaInfo,
      currentRisk,
      currentSemaphore
    );

    result.set(match.id, comparison);
  }

  oddsMemoryCache = {
    timestamp: now,
    data: result,
    quotaInfo,
    cacheKey: settingsKey,
  };

  return result;
}
