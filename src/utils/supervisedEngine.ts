import { ModelWeights, TennisMatch, FeedbackLogEntry, AIPrediction } from '../types/tennis.js';

export const DEFAULT_MODEL_WEIGHTS: ModelWeights = {
  surfaceElo: 0.14,          // 1. Elo Rating específico en la superficie actual
  surfaceH2H: 0.12,          // H2H específico en la superficie del partido
  fatigueRest: 0.11,         // Desgaste físico / fatiga acumulada
  breakPointClutch: 0.10,    // 2. Factor 'Clutch' en bolas de break bajo presión
  returnPressure: 0.09,      // Presión al resto y puntos ganados al 2º saque
  serveMetrics: 0.08,        // 1er servicio y aces por partido
  surfaceWinRate: 0.07,      // % victorias en la superficie del torneo
  ranking: 0.06,             // Diferencial de ranking ATP/WTA
  restDays: 0.05,            // 3. Días de descanso / gap de viaje y recuperación
  recentForm: 0.04,          // Racha últimos 10 encuentros
  weatherSensitivity: 0.04,  // 4. Sensibilidad al viento y altitud en pista exterior
  handMatchup: 0.03,         // Dinámica táctica zurdo vs diestro
  liveMomentum: 0.03,        // 5. Índice de inercia y momentum de juegos/sets recientes
  courtPace: 0.02,           // Velocidad de la pista (CPI)
  tournamentStakes: 0.02,    // Puntos a defender y carrera a las ATP Finals
  learningRate: 0.008,       // Tasa de aprendizaje conservadora (0.008) para máxima estabilidad
  iterationsCount: 0,
  miniBatchCount: 0,
  accumulatedGradients: {},
  lastUpdated: new Date().toISOString(),
};

export const MINI_BATCH_SIZE = 5;

const STORAGE_KEY_WEIGHTS = 'acepredict_model_weights_v3';
const STORAGE_KEY_LOGS = 'acepredict_feedback_logs_v3';

const WEIGHT_FEATURE_KEYS: (keyof ModelWeights)[] = [
  'surfaceElo',
  'surfaceH2H',
  'fatigueRest',
  'breakPointClutch',
  'returnPressure',
  'serveMetrics',
  'surfaceWinRate',
  'ranking',
  'restDays',
  'recentForm',
  'weatherSensitivity',
  'handMatchup',
  'liveMomentum',
  'courtPace',
  'tournamentStakes',
];

/**
 * Ensures loaded weights stay within a conservative ±25% corridor around empirical baseline
 * and caps the learningRate to <= 0.01 so legacy profiles are automatically stabilized.
 */
export function stabilizeModelWeights(raw: Partial<ModelWeights>): ModelWeights {
  const merged: ModelWeights = {
    ...DEFAULT_MODEL_WEIGHTS,
    ...raw,
    learningRate:
      typeof raw.learningRate === 'number' && raw.learningRate > 0 && raw.learningRate <= 0.01
        ? raw.learningRate
        : DEFAULT_MODEL_WEIGHTS.learningRate,
    miniBatchCount: typeof raw.miniBatchCount === 'number' ? raw.miniBatchCount % MINI_BATCH_SIZE : 0,
    accumulatedGradients: raw.accumulatedGradients && typeof raw.accumulatedGradients === 'object' ? raw.accumulatedGradients : {},
  };

  let sum = 0;
  for (const k of WEIGHT_FEATURE_KEYS) {
    const defVal = (DEFAULT_MODEL_WEIGHTS[k] as number) ?? 0.06;
    const curVal = typeof merged[k] === 'number' ? (merged[k] as number) : defVal;
    const minCorridor = Math.max(0.015, defVal * 0.75);
    const maxCorridor = Math.min(0.18, defVal * 1.25);
    const clamped = Math.max(minCorridor, Math.min(maxCorridor, curVal));
    (merged as any)[k] = clamped;
    sum += clamped;
  }

  if (sum > 0) {
    for (const k of WEIGHT_FEATURE_KEYS) {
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
 * Calculates normalized multi-variable features for Player 1 relative to Player 2
 * Value is in [-1, +1] where +1 strongly favors P1, -1 strongly favors P2
 */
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
  const { player1, player2, h2h, courtConditions } = match;

  // 1. Surface Elo Rating Advantage (Baseline ~2000 Elo)
  const rank1 = typeof player1.stats?.rank === 'number' ? player1.stats.rank : ((player1 as any)?.rank || 50);
  const rank2 = typeof player2.stats?.rank === 'number' ? player2.stats.rank : ((player2 as any)?.rank || 50);
  const elo1 = player1.stats?.surfaceElo ?? Math.max(1600, 2200 - rank1 * 6);
  const elo2 = player2.stats?.surfaceElo ?? Math.max(1600, 2200 - rank2 * 6);
  const surfaceEloAdv = isNaN(elo1) || isNaN(elo2) ? 0 : Math.max(-1, Math.min(1, (elo1 - elo2) / 250));

  // 2. Surface-specific H2H
  const p1Wins = h2h.surfaceP1Wins ?? 0;
  const p2Wins = h2h.surfaceP2Wins ?? 0;
  const surfTotal = p1Wins + p2Wins;
  let surfaceH2HAdv = 0;
  if (surfTotal > 0) {
    surfaceH2HAdv = (p1Wins - p2Wins) / surfTotal;
  } else {
    const genTotal = (h2h.p1Wins || 0) + (h2h.p2Wins || 0);
    surfaceH2HAdv = genTotal > 0 ? ((h2h.p1Wins - h2h.p2Wins) / genTotal) * 0.7 : 0;
  }

  // 3. Fatigue / Rest Index (Lower fatigue index is better)
  const f1 = player1.stats.fatigueIndex ?? 25;
  const f2 = player2.stats.fatigueIndex ?? 25;
  const fatigueAdv = Math.max(-1, Math.min(1, (f2 - f1) / 35));

  // 4. Break Point Clutch Factor (% converted / saved under pressure)
  const clutch1 = player1.stats.breakPointClutch ?? Math.round(((player1.stats.breakPointsSavedPercentage ?? 62) + 40) / 1.6);
  const clutch2 = player2.stats.breakPointClutch ?? Math.round(((player2.stats.breakPointsSavedPercentage ?? 62) + 40) / 1.6);
  const breakPointClutchAdv = Math.max(-1, Math.min(1, (clutch1 - clutch2) / 18));

  // 5. Return Pressure & 2nd Serve Points Won
  const p1ReturnPower = ((player1.stats.returnPointsWon ?? 38) + (player1.stats.secondServePointsWon ?? 51)) / 2;
  const p2ReturnPower = ((player2.stats.returnPointsWon ?? 38) + (player2.stats.secondServePointsWon ?? 51)) / 2;
  const returnPressureAdv = Math.max(-1, Math.min(1, (p1ReturnPower - p2ReturnPower) / 8));

  // 6. Serve Power & Break Defense
  const p1Serve = ((player1.stats.firstServePercentage ?? 64) + (player1.stats.breakPointsSavedPercentage ?? 62)) / 2;
  const p2Serve = ((player2.stats.firstServePercentage ?? 64) + (player2.stats.breakPointsSavedPercentage ?? 62)) / 2;
  const serveMetricsAdv = Math.max(-1, Math.min(1, (p1Serve - p2Serve) / 12));

  // 7. Surface Win Rate %
  const surfDiff = ((player1.stats.surfaceWinRate ?? 65) - (player2.stats.surfaceWinRate ?? 65)) / 100;
  const surfaceWinRateAdv = Math.max(-1, Math.min(1, surfDiff * 2.2));

  // 8. Ranking log ratio
  const rankRatio = Math.log((player2.stats.rank || 40) / (player1.stats.rank || 40)) / Math.log(10);
  const rankingAdv = Math.max(-1, Math.min(1, rankRatio));

  // 9. Rest Gap & Travel Recovery
  const rest1 = player1.stats.restDays ?? 2;
  const rest2 = player2.stats.restDays ?? 2;
  const restDaysAdv = Math.max(-1, Math.min(1, (rest1 - rest2) / 3));

  // 10. Recent Form (last 10)
  const formDiff = ((player1.stats.overallWinRateLast10 ?? 60) - (player2.stats.overallWinRateLast10 ?? 60)) / 100;
  const recentFormAdv = Math.max(-1, Math.min(1, formDiff * 1.8));

  // 11. Weather, Wind & Altitude Sensitivity on outdoor courts
  const isOutdoor = !courtConditions?.isIndoor;
  const sens1 = player1.stats.windAltitudeSensitivity ?? 35;
  const sens2 = player2.stats.windAltitudeSensitivity ?? 35;
  const weatherSensitivityAdv = isOutdoor ? Math.max(-1, Math.min(1, (sens2 - sens1) / 30)) : 0;

  // 12. Hand Matchup (Left-handed advantage vs Right-handed)
  let handMatchupAdv = 0;
  if (player1.stats.hand === 'Left' && player2.stats.hand === 'Right') {
    handMatchupAdv = 0.25;
    if ((player2.stats.winRateVsOpposingHand ?? 50) < 50) handMatchupAdv += 0.2;
  } else if (player2.stats.hand === 'Left' && player1.stats.hand === 'Right') {
    handMatchupAdv = -0.25;
    if ((player1.stats.winRateVsOpposingHand ?? 50) < 50) handMatchupAdv -= 0.2;
  }

  // 13. Live Momentum & In-Game Dynamic
  const mom1 = player1.stats.liveMomentumIndex ?? 50;
  const mom2 = player2.stats.liveMomentumIndex ?? 50;
  const liveMomentumAdv = Math.max(-1, Math.min(1, (mom1 - mom2) / 35));

  // 14. Court Pace (Fast court amplifies big servers; slow court favors baseliners)
  const isFastCourt = courtConditions?.paceIndex?.includes('Rápida') || match.surface === 'Hard';
  const aceDiff = (player1.stats.acesPerMatch ?? 5) - (player2.stats.acesPerMatch ?? 5);
  const courtPaceAdv = isFastCourt ? Math.max(-0.6, Math.min(0.6, aceDiff / 10)) : 0;

  // 15. Tournament Stakes / Points to Defend / Race to Finals
  const p1Stakes = (player1.stats.pointsToDefend ?? 90) + (player1.stats.raceToTurinRank && player1.stats.raceToTurinRank <= 10 ? 150 : 0);
  const p2Stakes = (player2.stats.pointsToDefend ?? 90) + (player2.stats.raceToTurinRank && player2.stats.raceToTurinRank <= 10 ? 150 : 0);
  const tournamentStakesAdv = Math.max(-0.5, Math.min(0.5, (p1Stakes - p2Stakes) / 300));

  return {
    surfaceEloAdv,
    surfaceH2HAdv,
    fatigueAdv,
    breakPointClutchAdv,
    returnPressureAdv,
    serveMetricsAdv,
    surfaceWinRateAdv,
    rankingAdv,
    restDaysAdv,
    recentFormAdv,
    weatherSensitivityAdv,
    handMatchupAdv,
    liveMomentumAdv,
    courtPaceAdv,
    tournamentStakesAdv,
  };
}

/**
 * Computes calibrated win probability incorporating all 15 specialized tennis variables
 */
export function computeMatchPrediction(
  match: TennisMatch,
  weights: ModelWeights
): AIPrediction {
  const adv = calculateMatchFeatureAdvantage(match);

  // Weighted score favoring Player 1 (positive) or Player 2 (negative)
  let weightedScore =
    (weights.surfaceElo ?? 0.14) * adv.surfaceEloAdv +
    weights.surfaceH2H * adv.surfaceH2HAdv +
    weights.fatigueRest * adv.fatigueAdv +
    (weights.breakPointClutch ?? 0.10) * adv.breakPointClutchAdv +
    weights.returnPressure * adv.returnPressureAdv +
    weights.serveMetrics * adv.serveMetricsAdv +
    weights.surfaceWinRate * adv.surfaceWinRateAdv +
    weights.ranking * adv.rankingAdv +
    (weights.restDays ?? 0.05) * adv.restDaysAdv +
    weights.recentForm * adv.recentFormAdv +
    (weights.weatherSensitivity ?? 0.04) * adv.weatherSensitivityAdv +
    weights.handMatchup * adv.handMatchupAdv +
    (weights.liveMomentum ?? 0.03) * adv.liveMomentumAdv +
    weights.courtPace * adv.courtPaceAdv +
    weights.tournamentStakes * adv.tournamentStakesAdv;

  // Real-time Medical & Injury Alert Impact from internet search
  if (match.injuryAlert && match.injuryAlert.hasIssue) {
    const penalty = (match.injuryAlert.impactPercentage || 8) / 30;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const alertPlayer = norm(match.injuryAlert.playerName);
    if (alertPlayer.includes(norm(match.player1.name)) || norm(match.player1.name).includes(alertPlayer)) {
      weightedScore -= penalty;
    } else if (alertPlayer.includes(norm(match.player2.name)) || norm(match.player2.name).includes(alertPlayer)) {
      weightedScore += penalty;
    }
  }

  // Logistic sigmoid
  const k = 2.4;
  const probP1 = 1 / (1 + Math.exp(-k * weightedScore));

  const p1IsPredicted = probP1 >= 0.5;
  const rawWinProb = p1IsPredicted ? probP1 : 1 - probP1;
  const winProbability = Math.round((0.52 + (rawWinProb - 0.5) * 0.85) * 1000) / 10;

  const predictedWinner = p1IsPredicted ? match.player1 : match.player2;
  const rival = p1IsPredicted ? match.player2 : match.player1;

  const sumWeights =
    (weights.surfaceElo ?? 0.14) +
    weights.surfaceH2H +
    weights.fatigueRest +
    (weights.breakPointClutch ?? 0.10) +
    weights.returnPressure +
    weights.serveMetrics +
    weights.surfaceWinRate +
    weights.ranking +
    (weights.restDays ?? 0.05) +
    weights.recentForm +
    (weights.weatherSensitivity ?? 0.04) +
    weights.handMatchup +
    (weights.liveMomentum ?? 0.03) +
    weights.courtPace +
    weights.tournamentStakes;

  const featureContributions = {
    surfaceElo: Math.round(((weights.surfaceElo ?? 0.14) / sumWeights) * 100),
    h2hSurface: Math.round((weights.surfaceH2H / sumWeights) * 100),
    fatigueRest: Math.round((weights.fatigueRest / sumWeights) * 100),
    breakPointClutch: Math.round(((weights.breakPointClutch ?? 0.10) / sumWeights) * 100),
    returnPressure: Math.round((weights.returnPressure / sumWeights) * 100),
    serveMetrics: Math.round((weights.serveMetrics / sumWeights) * 100),
    surfaceWinRate: Math.round((weights.surfaceWinRate / sumWeights) * 100),
    ranking: Math.round((weights.ranking / sumWeights) * 100),
    restDays: Math.round(((weights.restDays ?? 0.05) / sumWeights) * 100),
    recentForm: Math.round((weights.recentForm / sumWeights) * 100),
    weatherSensitivity: Math.round(((weights.weatherSensitivity ?? 0.04) / sumWeights) * 100),
    handMatchup: Math.round((weights.handMatchup / sumWeights) * 100),
    liveMomentum: Math.round(((weights.liveMomentum ?? 0.03) / sumWeights) * 100),
  };

  const confidenceTier: 'high' | 'medium' | 'moderate' =
    winProbability >= 72 ? 'high' : winProbability >= 62 ? 'medium' : 'moderate';

  const expectedSets = winProbability >= 74 ? '2 - 0' : '2 - 1';

  // Construct comprehensive tactical key factor bullets based on the 11+ variables
  const keyFactors: string[] = [];

  // 1. Surface Elo
  const p1Elo = match.player1.stats.surfaceElo ?? 2000;
  const p2Elo = match.player2.stats.surfaceElo ?? 2000;
  const eloDiff = p1IsPredicted ? p1Elo - p2Elo : p2Elo - p1Elo;
  if (eloDiff >= 60) {
    keyFactors.push(
      `📊 Elo en ${match.surface}: ${predictedWinner.shortName} posee mayor rating competitivo en esta superficie (${p1IsPredicted ? p1Elo : p2Elo} vs ${p1IsPredicted ? p2Elo : p1Elo} pts Elo).`
    );
  }

  // 2. Break Point Clutch
  const p1Clutch = match.player1.stats.breakPointClutch ?? 62;
  const p2Clutch = match.player2.stats.breakPointClutch ?? 62;
  const clutchDiff = p1IsPredicted ? p1Clutch - p2Clutch : p2Clutch - p1Clutch;
  if (clutchDiff >= 5) {
    keyFactors.push(
      `🔥 Factor 'Clutch' en Quiebres: ${predictedWinner.shortName} convierte y salva bolas de break con mayor efectividad bajo presión (${p1IsPredicted ? p1Clutch : p2Clutch}% vs ${p1IsPredicted ? p2Clutch : p1Clutch}%).`
    );
  }

  // 3. Fatigue / Rest
  const p1Fatigue = match.player1.stats.fatigueIndex ?? 25;
  const p2Fatigue = match.player2.stats.fatigueIndex ?? 25;
  const fatigueDiff = p1IsPredicted ? p2Fatigue - p1Fatigue : p1Fatigue - p2Fatigue;
  if (fatigueDiff >= 12) {
    keyFactors.push(
      `⚡ Cansancio/Fatiga: ${predictedWinner.shortName} llega descansado con menor carga de horas en pista frente al desgaste acumulado de ${rival.shortName}.`
    );
  }

  // 4. Surface H2H
  const sWinsPred = p1IsPredicted ? (match.h2h.surfaceP1Wins ?? 0) : (match.h2h.surfaceP2Wins ?? 0);
  const sWinsRiv = p1IsPredicted ? (match.h2h.surfaceP2Wins ?? 0) : (match.h2h.surfaceP1Wins ?? 0);
  if (sWinsPred > sWinsRiv) {
    keyFactors.push(
      `🎾 H2H en ${match.surface}: Dominio directo (${sWinsPred}-${sWinsRiv}) específicamente sobre esta superficie.`
    );
  }

  // 5. Rest Gap & Days
  const p1Rest = match.player1.stats.restDays ?? 2;
  const p2Rest = match.player2.stats.restDays ?? 2;
  const restDiff = p1IsPredicted ? p1Rest - p2Rest : p2Rest - p1Rest;
  if (restDiff >= 1) {
    keyFactors.push(
      `🛌 Ventana de Descanso: ${predictedWinner.shortName} cuenta con ${p1IsPredicted ? p1Rest : p2Rest} días de recuperación sin desgaste de viajes consecutivos.`
    );
  }

  // 6. Return & 2nd serve
  const predReturn = predictedWinner.stats.returnPointsWon ?? 40;
  const predSecond = predictedWinner.stats.secondServePointsWon ?? 53;
  if (predReturn >= 40 || predSecond >= 52) {
    keyFactors.push(
      `🎯 Presión al Resto: ${predictedWinner.shortName} gana el ${predSecond}% de puntos en el 2º saque rival, generando quiebres frecuentes.`
    );
  }

  // 7. Hand Matchup
  if (predictedWinner.stats.hand === 'Left' && rival.stats.hand === 'Right') {
    keyFactors.push(
      `✋ Dinámica Zurdo/Diestro: Efecto liftado zurdo de ${predictedWinner.shortName} atacando la diagonal del revés de ${rival.shortName}.`
    );
  }

  // 8. Weather, Wind & Altitude Sensitivity
  if (match.courtConditions && !match.courtConditions.isIndoor) {
    const p1Sens = match.player1.stats.windAltitudeSensitivity ?? 35;
    const p2Sens = match.player2.stats.windAltitudeSensitivity ?? 35;
    if (p1IsPredicted ? p2Sens > p1Sens + 10 : p1Sens > p2Sens + 10) {
      keyFactors.push(
        `💨 Clima y Viento Exterior: ${rival.shortName} es más sensible a condiciones de viento o altitud, aumentando su ratio de errores no forzados.`
      );
    }
  }

  // 9. Stakes / Ranking
  keyFactors.push(
    `🏆 Motivación & Ranking: Diferencial ATP/WTA (#${predictedWinner.stats.rank} vs #${rival.stats.rank}) y puntos críticos en juego.`
  );

  // 10. Medical / Injury Alert from internet search
  if (match.injuryAlert && match.injuryAlert.hasIssue) {
    keyFactors.push(
      `🚨 Búsqueda en Internet: ${match.injuryAlert.headline} (${match.injuryAlert.details}). Impacto estimado: -${match.injuryAlert.impactPercentage}% en probabilidad para ${match.injuryAlert.playerName}.`
    );
  }

  const tacticalAnalysis = `${predictedWinner.name} parte como favorito con un ${winProbability}% de probabilidad. El cruce de variables (Elo en ${match.surface}, factor 'clutch' en bolas de break, fatiga acumulada, resto y adaptación climática${match.injuryAlert?.hasIssue ? ', ajustado por reporte médico en internet' : ''}) respalda sólidamente el pronóstico en sets (${expectedSets}).`;

  return {
    predictedWinnerId: predictedWinner.id,
    winProbability,
    confidenceTier,
    expectedSets,
    keyFactors,
    tacticalAnalysis,
    featureContributions,
  };
}

/**
 * Supervised Online Gradient Update across all 15 parameters
 */
export function updateWeightsWithFeedback(
  currentWeights: ModelWeights,
  match: TennisMatch,
  feedback: 'hit' | 'miss' | 'void',
  actualWinnerId?: string
): { updatedWeights: ModelWeights; logEntry: FeedbackLogEntry } {
  const adv = calculateMatchFeatureAdvantage(match);
  // 1. Tasa de Aprendizaje Conservadora: acotada estrictamente a <= 0.01 (por defecto 0.008)
  const lr =
    typeof currentWeights.learningRate === 'number' &&
    currentWeights.learningRate > 0 &&
    currentWeights.learningRate <= 0.01
      ? currentWeights.learningRate
      : DEFAULT_MODEL_WEIGHTS.learningRate;

  const p1WasPredicted = match.aiPrediction.predictedWinnerId === match.player1.id;
  const sign = p1WasPredicted ? 1 : -1;

  const featuresForPredicted = {
    surfaceElo: sign * adv.surfaceEloAdv,
    surfaceH2H: sign * adv.surfaceH2HAdv,
    fatigueRest: sign * adv.fatigueAdv,
    breakPointClutch: sign * adv.breakPointClutchAdv,
    returnPressure: sign * adv.returnPressureAdv,
    serveMetrics: sign * adv.serveMetricsAdv,
    surfaceWinRate: sign * adv.surfaceWinRateAdv,
    ranking: sign * adv.rankingAdv,
    restDays: sign * adv.restDaysAdv,
    recentForm: sign * adv.recentFormAdv,
    weatherSensitivity: sign * adv.weatherSensitivityAdv,
    handMatchup: sign * adv.handMatchupAdv,
    liveMomentum: sign * adv.liveMomentumAdv,
    courtPace: sign * adv.courtPaceAdv,
    tournamentStakes: sign * adv.tournamentStakesAdv,
  };

  const newWeights: ModelWeights = {
    ...currentWeights,
    learningRate: lr,
  };
  let primaryMisleadingFeature = 'Ranking';
  let primarySupportedFeature = 'Elo en Superficie';

  const keys: (keyof typeof featuresForPredicted)[] = [
    'surfaceElo',
    'surfaceH2H',
    'fatigueRest',
    'breakPointClutch',
    'returnPressure',
    'serveMetrics',
    'surfaceWinRate',
    'ranking',
    'restDays',
    'recentForm',
    'weatherSensitivity',
    'handMatchup',
    'liveMomentum',
    'courtPace',
    'tournamentStakes',
  ];

  // Predicted probability in [0.50, 0.95]
  const predictedProb = Math.max(0.50, Math.min(0.95, (match.aiPrediction.winProbability || 65) / 100));

  // 2. Regularización Bayesiana Reforzada - Weight Shrinkage (L2 Drift Penalty)
  // Fuerza de retorno firme hacia DEFAULT_MODEL_WEIGHTS (lambda = 0.22) + tope de paso máximo (±0.003)
  const lambdaShrinkage = 0.22;
  const maxStepDelta = 0.003;

  const prevGradients: Record<string, number> = { ...(currentWeights.accumulatedGradients || {}) };
  let nextBatchCount = currentWeights.miniBatchCount || 0;
  let batchApplied = false;

  if (feedback === 'hit' || feedback === 'miss') {
    const error = feedback === 'hit' ? 1.0 - predictedProb : 0.0 - predictedProb;
    let maxVal = -1;

    for (const key of keys) {
      const featVal = featuresForPredicted[key];
      prevGradients[key] = (prevGradients[key] || 0) + error * featVal;

      if (featVal > maxVal) {
        maxVal = featVal;
        if (feedback === 'hit') {
          primarySupportedFeature = key;
        } else {
          primaryMisleadingFeature = key;
        }
      }
    }

    nextBatchCount += 1;

    // 3. Mini-Batch Gradient Descent: Solo recalibrar los pesos cada MINI_BATCH_SIZE (5) partidos
    if (nextBatchCount >= MINI_BATCH_SIZE) {
      batchApplied = true;
      for (const key of keys) {
        const defaultVal = DEFAULT_MODEL_WEIGHTS[key] ?? 0.06;
        const currentVal = currentWeights[key] ?? defaultVal;

        // Promedio del gradiente en los 5 partidos del Mini-Batch
        const meanGrad = (prevGradients[key] || 0) / MINI_BATCH_SIZE;
        // Paso de gradiente conservador con tope estricto
        const rawDelta = lr * meanGrad;
        const dataDelta = Math.max(-maxStepDelta, Math.min(maxStepDelta, rawDelta));
        // Penalización L2 (Weight Shrinkage) hacia el conocimiento base empírico
        const driftPenalty = -lambdaShrinkage * (currentVal - defaultVal);

        // Corredor conservador (±25% respecto al peso base a priori)
        const minCorridor = Math.max(0.015, defaultVal * 0.75);
        const maxCorridor = Math.min(0.18, defaultVal * 1.25);
        const updatedVal = currentVal + dataDelta + driftPenalty;
        newWeights[key] = Math.max(minCorridor, Math.min(maxCorridor, updatedVal));
      }

      // Normalizar para que los 15 pesos sumen exactamente 1.000 (100%)
      const sum = keys.reduce((acc, k) => acc + (newWeights[k] ?? 0.05), 0);
      keys.forEach((k) => {
        newWeights[k] = Math.round(((newWeights[k] ?? 0.05) / sum) * 1000) / 1000;
      });

      newWeights.miniBatchCount = 0;
      newWeights.accumulatedGradients = {};
    } else {
      // Conservar los pesos intactos mientras se completa el Mini-Batch de 5 partidos
      newWeights.miniBatchCount = nextBatchCount;
      newWeights.accumulatedGradients = prevGradients;
    }

    newWeights.iterationsCount = (currentWeights.iterationsCount || 0) + 1;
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
      case 'surfaceElo': return 'Elo Rating por Superficie';
      case 'surfaceH2H': return 'H2H en Superficie';
      case 'fatigueRest': return 'Fatiga y Cansancio';
      case 'breakPointClutch': return 'Factor Clutch en Bolas de Break';
      case 'returnPressure': return 'Presión al Resto / 2º Saque';
      case 'serveMetrics': return 'Potencia de 1er Saque';
      case 'surfaceWinRate': return 'Eficacia en Superficie';
      case 'ranking': return 'Ranking ATP/WTA';
      case 'restDays': return 'Días de Descanso y Viaje';
      case 'recentForm': return 'Forma Reciente';
      case 'weatherSensitivity': return 'Adaptación al Viento y Clima';
      case 'handMatchup': return 'Mano Zurdo vs Diestro';
      case 'liveMomentum': return 'Momentum en Vivo';
      case 'courtPace': return 'Velocidad de Pista';
      case 'tournamentStakes': return 'Puntos en Juego / Motivación';
      default: return k;
    }
  };

  const batchStatusTag =
    feedback === 'void'
      ? ''
      : batchApplied
      ? ` [Mini-Batch 5/5 Completado: Pesos actualizados con promedio de 5 partidos, LR=${lr} y L2 Shrinkage=${lambdaShrinkage}]`
      : ` [Mini-Batch ${nextBatchCount}/${MINI_BATCH_SIZE} en acumulación: Gradiente guardado, pesos estables hasta completar 5 partidos]`;

  const diagnosis =
    feedback === 'hit'
      ? `Acierto confirmado (+Refuerzo). La variable "${friendlyName(primarySupportedFeature)}" validó la ventaja proyectada.${batchStatusTag}`
      : feedback === 'void'
      ? `Partido finalizado en empate, retiro por lesión o walkover. Se conserva la calibración sin penalizar al modelo.`
      : `Diagnóstico del error: El modelo apoyó "${friendlyName(primaryMisleadingFeature)}", pero ${rivalName} desequilibró el encuentro en variables complementarias.${batchStatusTag}`;

  const logEntry: FeedbackLogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    matchId: match.id,
    matchTitle: `${match.player1.name} vs ${match.player2.name}`,
    predictedWinner: predictedWinnerName,
    actualWinner: resolvedActualWinner,
    outcome: feedback,
    confidence: match.aiPrediction.winProbability,
    timestamp: new Date().toISOString(),
    weightsBefore: { ...currentWeights },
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
