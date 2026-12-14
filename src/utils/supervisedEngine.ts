import { ModelWeights, TennisMatch, FeedbackLogEntry, AIPrediction } from '../types/tennis.js';
import {
  CoreFeatureAvailability,
  CoreFeatureVector,
  CoreModelCoefficients,
  DEFAULT_CORE_COEFFICIENTS,
  assessDataQuality,
  clamp,
  computeEloAdvantage,
  computeH2HAdvantage,
  computeRankingAdvantage,
  predictCoreProbability,
} from './corePredictionModel.js';

/**
 * Default normalized weights for real measured variables only.
 * Legacy keys are kept at 0 for backward compatibility with synced user profiles.
 */
export const DEFAULT_MODEL_WEIGHTS: ModelWeights = {
  surfaceElo: 0.34,
  ranking: 0.24,
  surfaceWinRate: 0.14,
  recentForm: 0.12,
  surfaceH2H: 0.08,
  fatigueRest: 0.05,
  restDays: 0.03,
  // Legacy unmeasured variables kept at 0 so they never distort live probabilities
  serveMetrics: 0.0,
  returnPressure: 0.0,
  breakPointClutch: 0.0,
  liveMomentum: 0.0,
  handMatchup: 0.0,
  courtPace: 0.0,
  weatherSensitivity: 0.0,
  tournamentStakes: 0.0,
  learningRate: 0.005,
  iterationsCount: 0,
  miniBatchCount: 0,
  accumulatedGradients: {},
  lastUpdated: new Date().toISOString(),
};

export const MINI_BATCH_SIZE = 5;

const STORAGE_KEY_WEIGHTS = 'acepredict_model_weights_v4';
const STORAGE_KEY_LOGS = 'acepredict_feedback_logs_v3';

const ACTIVE_REAL_WEIGHT_KEYS: (keyof ModelWeights)[] = [
  'surfaceElo',
  'ranking',
  'surfaceWinRate',
  'recentForm',
  'surfaceH2H',
  'fatigueRest',
  'restDays',
];

export function stabilizeModelWeights(raw: Partial<ModelWeights>): ModelWeights {
  const merged: ModelWeights = {
    ...DEFAULT_MODEL_WEIGHTS,
    ...raw,
    // Always keep unmeasured legacy weights at 0
    serveMetrics: 0,
    returnPressure: 0,
    breakPointClutch: 0,
    liveMomentum: 0,
    handMatchup: 0,
    courtPace: 0,
    weatherSensitivity: 0,
    tournamentStakes: 0,
    learningRate:
      typeof raw.learningRate === 'number' && raw.learningRate > 0 && raw.learningRate <= 0.01
        ? raw.learningRate
        : DEFAULT_MODEL_WEIGHTS.learningRate,
    miniBatchCount: typeof raw.miniBatchCount === 'number' ? raw.miniBatchCount % MINI_BATCH_SIZE : 0,
    accumulatedGradients:
      raw.accumulatedGradients && typeof raw.accumulatedGradients === 'object' ? raw.accumulatedGradients : {},
  };

  let sum = 0;
  for (const k of ACTIVE_REAL_WEIGHT_KEYS) {
    const defVal = (DEFAULT_MODEL_WEIGHTS[k] as number) ?? 0.1;
    const curVal = typeof merged[k] === 'number' && (merged[k] as number) > 0 ? (merged[k] as number) : defVal;
    const minCorridor = Math.max(0.01, defVal * 0.6);
    const maxCorridor = Math.min(0.55, defVal * 1.4);
    const clamped = Math.max(minCorridor, Math.min(maxCorridor, curVal));
    (merged as any)[k] = clamped;
    sum += clamped;
  }

  if (sum > 0) {
    for (const k of ACTIVE_REAL_WEIGHT_KEYS) {
      (merged as any)[k] = Math.round((((merged[k] as number) ?? 0.05) / sum) * 1000) / 1000;
    }
  }

  return merged;
}

export function loadModelWeights(): ModelWeights {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_WEIGHTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return stabilizeModelWeights(parsed);
    }
  } catch (e) {
    console.error('Error loading weights from storage:', e);
  }
  return { ...DEFAULT_MODEL_WEIGHTS };
}

export function saveModelWeights(weights: ModelWeights): void {
  try {
    localStorage.setItem(STORAGE_KEY_WEIGHTS, JSON.stringify(weights));
  } catch (e) {
    console.error('Error saving weights:', e);
  }
}

export function loadFeedbackLogs(): FeedbackLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOGS);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.error('Error loading feedback logs:', e);
  }
  return [];
}

export function saveFeedbackLogs(logs: FeedbackLogEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(logs));
  } catch (e) {
    console.error('Error saving feedback logs:', e);
  }
}

/**
 * Extracts strictly real feature vector + availability metadata from a TennisMatch.
 * Never fabricates missing stats or H2H.
 */
export function extractRealMatchFeatures(match: TennisMatch): {
  core: CoreFeatureVector;
  availability: CoreFeatureAvailability;
} {
  const { player1, player2, h2h } = match;
  const s1 = player1.stats;
  const s2 = player2.stats;

  const rank1 = typeof s1.rank === 'number' && s1.rank > 0 ? s1.rank : 0;
  const rank2 = typeof s2.rank === 'number' && s2.rank > 0 ? s2.rank : 0;
  const hasRealRankP1 = s1.hasRealRank !== undefined ? s1.hasRealRank : rank1 > 0;
  const hasRealRankP2 = s2.hasRealRank !== undefined ? s2.hasRealRank : rank2 > 0;

  const hasRealEloP1 = typeof s1.surfaceElo === 'number' && s1.surfaceElo > 0;
  const hasRealEloP2 = typeof s2.surfaceElo === 'number' && s2.surfaceElo > 0;

  const surfaceEloAdv =
    hasRealEloP1 && hasRealEloP2 ? computeEloAdvantage(s1.surfaceElo, s2.surfaceElo, 400) : 0;

  const overallElo1 = typeof s1.overallElo === 'number' && s1.overallElo > 0 ? s1.overallElo : s1.surfaceElo;
  const overallElo2 = typeof s2.overallElo === 'number' && s2.overallElo > 0 ? s2.overallElo : s2.surfaceElo;
  const overallEloAdv =
    hasRealEloP1 && hasRealEloP2 ? computeEloAdvantage(overallElo1, overallElo2, 400) : 0;

  const rankingAdv = hasRealRankP1 && hasRealRankP2 ? computeRankingAdvantage(rank1, rank2) : 0;

  const hasSurfaceRecord =
    typeof s1.surfaceWinRate === 'number' && typeof s2.surfaceWinRate === 'number';
  const surfaceWinRateAdv = hasSurfaceRecord
    ? clamp(((s1.surfaceWinRate! - s2.surfaceWinRate!) / 100) * 1.5, -1, 1)
    : 0;

  const hasRecentForm =
    typeof s1.overallWinRateLast10 === 'number' && typeof s2.overallWinRateLast10 === 'number';
  const recentFormAdv = hasRecentForm
    ? clamp(((s1.overallWinRateLast10! - s2.overallWinRateLast10!) / 100) * 1.5, -1, 1)
    : 0;

  const totalH2H =
    (h2h?.p1Wins || 0) +
    (h2h?.p2Wins || 0) +
    (h2h?.surfaceP1Wins || 0) +
    (h2h?.surfaceP2Wins || 0);
  const hasRealH2H = Boolean(h2h?.isVerified !== false && totalH2H > 0);
  const h2hAdv = hasRealH2H
    ? computeH2HAdvantage(h2h.p1Wins || 0, h2h.p2Wins || 0, h2h.surfaceP1Wins || 0, h2h.surfaceP2Wins || 0)
    : 0;

  const hasRealLoad =
    typeof s1.hoursOnCourtLast3Days === 'number' || typeof s2.hoursOnCourtLast3Days === 'number';
  let fatigueRestAdv = 0;
  if (hasRealLoad) {
    const h1 = s1.hoursOnCourtLast3Days ?? 0;
    const h2 = s2.hoursOnCourtLast3Days ?? 0;
    // Lower recent court load favors freshness (scaled conservatively over 6h)
    fatigueRestAdv = clamp((h2 - h1) / 6, -1, 1);
  } else if (typeof s1.restDays === 'number' && typeof s2.restDays === 'number') {
    fatigueRestAdv = clamp((s1.restDays - s2.restDays) / 4, -1, 1);
  }

  return {
    core: {
      surfaceEloAdv,
      overallEloAdv,
      rankingAdv,
      surfaceWinRateAdv,
      recentFormAdv,
      h2hAdv,
      fatigueRestAdv,
    },
    availability: {
      hasRealRankP1,
      hasRealRankP2,
      hasRealEloP1,
      hasRealEloP2,
      hasSurfaceRecord,
      hasRecentForm,
      hasRealH2H,
      hasRealLoad,
    },
  };
}

/**
 * Maps live ModelWeights cleanly onto the unified calibrated logistic coefficients
 * so live predictions and walk-forward backtests use the exact same mathematical core.
 */
export function weightsToCoreCoefficients(weights: ModelWeights): CoreModelCoefficients {
  const safe = stabilizeModelWeights(weights);
  const eloRatio = safe.surfaceElo / DEFAULT_MODEL_WEIGHTS.surfaceElo;
  const rankRatio = safe.ranking / DEFAULT_MODEL_WEIGHTS.ranking;
  const surfRatio = safe.surfaceWinRate / DEFAULT_MODEL_WEIGHTS.surfaceWinRate;
  const formRatio = safe.recentForm / DEFAULT_MODEL_WEIGHTS.recentForm;
  const h2hRatio = safe.surfaceH2H / DEFAULT_MODEL_WEIGHTS.surfaceH2H;
  const fatRatio =
    (safe.fatigueRest + (safe.restDays ?? 0)) /
    (DEFAULT_MODEL_WEIGHTS.fatigueRest + DEFAULT_MODEL_WEIGHTS.restDays);

  return {
    surfaceElo: DEFAULT_CORE_COEFFICIENTS.surfaceElo * eloRatio,
    overallElo: DEFAULT_CORE_COEFFICIENTS.overallElo * eloRatio,
    ranking: DEFAULT_CORE_COEFFICIENTS.ranking * rankRatio,
    surfaceWinRate: DEFAULT_CORE_COEFFICIENTS.surfaceWinRate * surfRatio,
    recentForm: DEFAULT_CORE_COEFFICIENTS.recentForm * formRatio,
    h2h: DEFAULT_CORE_COEFFICIENTS.h2h * h2hRatio,
    fatigueRest: DEFAULT_CORE_COEFFICIENTS.fatigueRest * fatRatio,
    bias: DEFAULT_CORE_COEFFICIENTS.bias,
  };
}

export function calculateMatchFeatureAdvantage(match: TennisMatch): {
  surfaceEloAdv: number;
  surfaceH2HAdv: number;
  fatigueAdv: number;
  breakPointClutchAdv: number;
  returnPressureAdv: number;
  serveMetricsAdv: number;
  surfaceWinRateAdv: number;
  rankingAdv: number;
  restDaysAdv: number;
  recentFormAdv: number;
  weatherSensitivityAdv: number;
  handMatchupAdv: number;
  liveMomentumAdv: number;
  courtPaceAdv: number;
  tournamentStakesAdv: number;
} {
  const { core } = extractRealMatchFeatures(match);
  return {
    surfaceEloAdv: core.surfaceEloAdv,
    surfaceH2HAdv: core.h2hAdv,
    fatigueAdv: core.fatigueRestAdv,
    restDaysAdv: core.fatigueRestAdv,
    surfaceWinRateAdv: core.surfaceWinRateAdv,
    rankingAdv: core.rankingAdv,
    recentFormAdv: core.recentFormAdv,
    // Unmeasured legacy features are strictly 0
    breakPointClutchAdv: 0,
    returnPressureAdv: 0,
    serveMetricsAdv: 0,
    weatherSensitivityAdv: 0,
    handMatchupAdv: 0,
    liveMomentumAdv: 0,
    courtPaceAdv: 0,
    tournamentStakesAdv: 0,
  };
}

export function computeMatchPrediction(
  match: TennisMatch,
  weights: ModelWeights
): AIPrediction {
  const { core, availability } = extractRealMatchFeatures(match);
  const { dataQuality, completenessScore, missingReasons } = assessDataQuality(availability);
  const coeffs = weightsToCoreCoefficients(weights);

  const { p1Prob } = predictCoreProbability(core, coeffs, availability);
  const p1IsPredicted = p1Prob >= 0.5;
  const rawWinProb = p1IsPredicted ? p1Prob : 1 - p1Prob;

  // Honest calibrated probability rounded to 0.1% (no artificial 75% ceiling distortion)
  const winProbability = Math.round(rawWinProb * 1000) / 10;

  const predictedWinner = p1IsPredicted ? match.player1 : match.player2;
  const rival = p1IsPredicted ? match.player2 : match.player1;

  const safeWeights = stabilizeModelWeights(weights);
  const sumWeights =
    safeWeights.surfaceElo +
    safeWeights.ranking +
    safeWeights.surfaceWinRate +
    safeWeights.recentForm +
    safeWeights.surfaceH2H +
    safeWeights.fatigueRest +
    safeWeights.restDays;

  const featureContributions: Record<string, number> = {
    surfaceElo: Math.round((safeWeights.surfaceElo / sumWeights) * 100),
    ranking: Math.round((safeWeights.ranking / sumWeights) * 100),
    surfaceWinRate: Math.round((safeWeights.surfaceWinRate / sumWeights) * 100),
    recentForm: Math.round((safeWeights.recentForm / sumWeights) * 100),
    h2hSurface: Math.round((safeWeights.surfaceH2H / sumWeights) * 100),
    fatigueRest: Math.round(((safeWeights.fatigueRest + safeWeights.restDays) / sumWeights) * 100),
  };

  // Confidence tier is capped by dataQuality: incomplete/estimated matches can NEVER be 'high'
  let confidenceTier: 'high' | 'medium' | 'moderate' =
    winProbability >= 72 ? 'high' : winProbability >= 60 ? 'medium' : 'moderate';
  if (dataQuality === 'estimated') {
    confidenceTier = 'moderate';
  } else if (dataQuality === 'partial' && confidenceTier === 'high') {
    confidenceTier = 'medium';
  }

  const expectedSets = winProbability >= 74 ? '2 - 0' : '2 - 1';

  const keyFactors: string[] = [];

  if (availability.hasRealEloP1 && availability.hasRealEloP2) {
    const p1Elo = match.player1.stats.surfaceElo!;
    const p2Elo = match.player2.stats.surfaceElo!;
    const eloDiff = Math.abs(p1Elo - p2Elo);
    if (eloDiff >= 40) {
      keyFactors.push(
        `Elo en ${match.surface}: ${predictedWinner.shortName} (${p1IsPredicted ? p1Elo : p2Elo}) vs ${rival.shortName} (${p1IsPredicted ? p2Elo : p1Elo}).`
      );
    }
  }

  if (availability.hasRealRankP1 && availability.hasRealRankP2) {
    keyFactors.push(
      `Ranking oficial ATP/WTA: ${predictedWinner.shortName} (#${predictedWinner.stats.rank}) vs ${rival.shortName} (#${rival.stats.rank}).`
    );
  } else {
    keyFactors.push(
      `Datos incompletos: falta ranking oficial ATP/WTA para al menos un jugador (recomendación bloqueada).`
    );
  }

  if (availability.hasRealH2H) {
    const s1 = match.h2h.surfaceP1Wins ?? 0;
    const s2 = match.h2h.surfaceP2Wins ?? 0;
    if (s1 + s2 > 0) {
      keyFactors.push(`H2H verificado en ${match.surface}: ${s1} - ${s2}.`);
    } else {
      keyFactors.push(`H2H general verificado: ${match.h2h.p1Wins} - ${match.h2h.p2Wins}.`);
    }
  }

  if (availability.hasRealLoad) {
    const h1 = match.player1.stats.hoursOnCourtLast3Days ?? 0;
    const h2 = match.player2.stats.hoursOnCourtLast3Days ?? 0;
    keyFactors.push(
      `Carga real en pista (últimos 3 días ESPN): ${match.player1.shortName} ${h1}h vs ${match.player2.shortName} ${h2}h.`
    );
  }

  const qualityNote =
    dataQuality === 'verified'
      ? `Datos completos verificados (${completenessScore}/100).`
      : dataQuality === 'partial'
      ? `Datos parciales (${completenessScore}/100: basado principalmente en ranking oficial ESPN).`
      : `Datos incompletos (${completenessScore}/100): pronóstico solo orientativo, bloqueado para apuestas.`;

  const tacticalAnalysis = `${predictedWinner.name} proyectado con ${winProbability}% en ${match.surface} (${expectedSets}). ${qualityNote}`;

  return {
    predictedWinnerId: predictedWinner.id,
    winProbability,
    confidenceTier,
    expectedSets,
    keyFactors,
    tacticalAnalysis,
    featureContributions,
    dataQuality,
    dataCompletenessScore: completenessScore,
    missingDataReasons: missingReasons,
  };
}

export function updateWeightsWithFeedback(
  currentWeights: ModelWeights,
  match: TennisMatch,
  feedback: 'hit' | 'miss' | 'void',
  actualWinnerId?: string
): { updatedWeights: ModelWeights; logEntry: FeedbackLogEntry } {
  const safeCurrent = stabilizeModelWeights(currentWeights);
  const adv = calculateMatchFeatureAdvantage(match);
  const lr =
    typeof safeCurrent.learningRate === 'number' &&
    safeCurrent.learningRate > 0 &&
    safeCurrent.learningRate <= 0.01
      ? safeCurrent.learningRate
      : DEFAULT_MODEL_WEIGHTS.learningRate;

  const p1WasPredicted = match.aiPrediction.predictedWinnerId === match.player1.id;
  const sign = p1WasPredicted ? 1 : -1;

  const featuresForPredicted: Record<string, number> = {
    surfaceElo: sign * adv.surfaceEloAdv,
    ranking: sign * adv.rankingAdv,
    surfaceWinRate: sign * adv.surfaceWinRateAdv,
    recentForm: sign * adv.recentFormAdv,
    surfaceH2H: sign * adv.surfaceH2HAdv,
    fatigueRest: sign * adv.fatigueAdv,
    restDays: sign * adv.restDaysAdv,
  };

  const newWeights: ModelWeights = {
    ...safeCurrent,
    learningRate: lr,
  };
  let primaryMisleadingFeature = 'ranking';
  let primarySupportedFeature = 'surfaceElo';

  const predictedProb = clamp((match.aiPrediction.winProbability || 55) / 100, 0.5, 0.97);
  const lambdaShrinkage = 0.22;
  const maxStepDelta = 0.003;

  const prevGradients: Record<string, number> = { ...(safeCurrent.accumulatedGradients || {}) };
  let nextBatchCount = safeCurrent.miniBatchCount || 0;
  let batchApplied = false;

  if (feedback === 'hit' || feedback === 'miss') {
    const error = feedback === 'hit' ? 1.0 - predictedProb : 0.0 - predictedProb;
    let maxVal = -Infinity;

    for (const key of ACTIVE_REAL_WEIGHT_KEYS) {
      const featVal = featuresForPredicted[key] ?? 0;
      prevGradients[key] = (prevGradients[key] || 0) + error * featVal;

      if (featVal > maxVal) {
        maxVal = featVal;
        if (feedback === 'hit') primarySupportedFeature = key;
        else primaryMisleadingFeature = key;
      }
    }

    nextBatchCount += 1;

    if (nextBatchCount >= MINI_BATCH_SIZE) {
      batchApplied = true;
      for (const key of ACTIVE_REAL_WEIGHT_KEYS) {
        const defaultVal = (DEFAULT_MODEL_WEIGHTS[key] as number) ?? 0.1;
        const currentVal = (safeCurrent[key] as number) ?? defaultVal;

        const meanGrad = (prevGradients[key] || 0) / MINI_BATCH_SIZE;
        const rawDelta = lr * meanGrad;
        const dataDelta = clamp(rawDelta, -maxStepDelta, maxStepDelta);
        const driftPenalty = -lambdaShrinkage * (currentVal - defaultVal);

        const minCorridor = Math.max(0.01, defaultVal * 0.6);
        const maxCorridor = Math.min(0.55, defaultVal * 1.4);
        (newWeights as any)[key] = clamp(currentVal + dataDelta + driftPenalty, minCorridor, maxCorridor);
      }

      const sum = ACTIVE_REAL_WEIGHT_KEYS.reduce((acc, k) => acc + ((newWeights[k] as number) ?? 0.05), 0);
      ACTIVE_REAL_WEIGHT_KEYS.forEach((k) => {
        (newWeights as any)[k] = Math.round((((newWeights[k] as number) ?? 0.05) / sum) * 1000) / 1000;
      });

      newWeights.miniBatchCount = 0;
      newWeights.accumulatedGradients = {};
    } else {
      newWeights.miniBatchCount = nextBatchCount;
      newWeights.accumulatedGradients = prevGradients;
    }

    newWeights.iterationsCount = (safeCurrent.iterationsCount || 0) + 1;
    newWeights.lastUpdated = new Date().toISOString();
  }

  const predictedWinnerName =
    match.aiPrediction.predictedWinnerId === match.player1.id
      ? match.player1.name
      : match.player2.name;

  const rivalName =
    match.aiPrediction.predictedWinnerId === match.player1.id
      ? match.player2.name
      : match.player1.name;

  const resolvedActualWinner =
    feedback === 'void'
      ? 'Anulado / Empate / Retiro'
      : actualWinnerId === match.player1.id
      ? match.player1.name
      : actualWinnerId === match.player2.id
      ? match.player2.name
      : feedback === 'hit'
      ? predictedWinnerName
      : rivalName;

  const friendlyName = (k: string) => {
    switch (k) {
      case 'surfaceElo': return 'Elo por Superficie';
      case 'surfaceH2H': return 'H2H Verificado';
      case 'fatigueRest': return 'Carga Reciente (ESPN)';
      case 'surfaceWinRate': return 'Eficacia en Superficie';
      case 'ranking': return 'Ranking ATP/WTA';
      case 'restDays': return 'Descanso Reciente';
      case 'recentForm': return 'Forma Reciente';
      default: return k;
    }
  };

  const batchStatusTag =
    feedback === 'void'
      ? ''
      : batchApplied
      ? ` [Mini-Batch ${MINI_BATCH_SIZE}/${MINI_BATCH_SIZE} completado]`
      : ` [Mini-Batch ${nextBatchCount}/${MINI_BATCH_SIZE}]`;

  const diagnosis =
    feedback === 'hit'
      ? `Acierto confirmado. Variable principal: ${friendlyName(primarySupportedFeature)}.${batchStatusTag}`
      : feedback === 'void'
      ? `Partido anulado/retiro. Calibración conservada sin penalización.`
      : `Fallo registrado. Variable dominante: ${friendlyName(primaryMisleadingFeature)}; ganó ${rivalName}.${batchStatusTag}`;

  const logEntry: FeedbackLogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    matchId: match.id,
    matchTitle: `${match.player1.name} vs ${match.player2.name}`,
    predictedWinner: predictedWinnerName,
    actualWinner: resolvedActualWinner,
    outcome: feedback,
    confidence: match.aiPrediction.winProbability,
    timestamp: new Date().toISOString(),
    weightsBefore: { ...safeCurrent },
    weightsAfter: { ...newWeights },
    notes: diagnosis,
    autoValidated: match.autoValidated || false,
    isTop5: false,
    circuit: match.tour || (match.tournament?.toLowerCase().includes('wta') ? 'WTA' : 'ATP'),
  };

  return { updatedWeights: newWeights, logEntry };
}

export function sortMatchesByProbability(matches: TennisMatch[]): TennisMatch[] {
  return [...matches].sort((a, b) => {
    const probB = b.aiPrediction?.winProbability ?? 0;
    const probA = a.aiPrediction?.winProbability ?? 0;
    return probB - probA;
  });
}
