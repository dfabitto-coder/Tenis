export type DataQualityLevel = 'verified' | 'partial' | 'estimated';

export interface PlayerStats {
  rank: number;
  country: string;
  countryCode: string;
  hand: 'Right' | 'Left';
  surfaceWinRate?: number;
  overallWinRateLast10?: number;
  firstServePercentage?: number;
  breakPointsSavedPercentage?: number;
  acesPerMatch?: number;
  recentForm: ('W' | 'L')[];
  // Real-data provenance flags
  hasRealRank?: boolean;
  hasTourProfile?: boolean;
  hasRealLoad?: boolean;
  overallElo?: number;
  surfaceMatchesPlayed?: number;
  // Optional tour stats (only populated when backed by real source)
  secondServePointsWon?: number;
  returnPointsWon?: number;
  winRateVsOpposingHand?: number;
  fatigueIndex?: number;
  hoursOnCourtLast3Days?: number;
  pointsToDefend?: number;
  raceToTurinRank?: number;
  surfaceElo?: number;
  breakPointClutch?: number;
  restDays?: number;
  windAltitudeSensitivity?: number;
  liveMomentumIndex?: number;
}

export interface PlayerProfile {
  id: string;
  name: string;
  shortName: string;
  avatarUrl: string;
  stats: PlayerStats;
}

export interface H2HMatch {
  date: string;
  tournament: string;
  surface: 'Hard' | 'Clay' | 'Grass' | 'Indoor Hard';
  winnerId: string;
  score: string;
}

export interface H2HData {
  p1Wins: number;
  p2Wins: number;
  surfaceP1Wins?: number;
  surfaceP2Wins?: number;
  matches: H2HMatch[];
  isVerified?: boolean;
}

export interface CourtConditions {
  paceIndex: 'Rápida (CPI > 40)' | 'Media (CPI 35-40)' | 'Lenta (CPI < 35)';
  isIndoor: boolean;
  altitudeMeters: number;
  weatherSummary: string;
  windSpeedKmH?: number;
  humidityPercentage?: number;
}

export interface LiveScore {
  statusText: string;
  currentSet: number;
  sets: { p1: number; p2: number }[];
  currentGame: { p1: string; p2: string };
  servingPlayerId: string;
}

export interface AIPrediction {
  predictedWinnerId: string;
  winProbability: number;
  confidenceTier: 'high' | 'medium' | 'moderate';
  expectedSets: string;
  keyFactors: string[];
  tacticalAnalysis: string;
  featureContributions: Record<string, number>;
  dataQuality?: DataQualityLevel;
  dataCompletenessScore?: number;
  missingDataReasons?: string[];
}

export type PredictionFeedback = 'hit' | 'miss' | 'void' | 'pending';

export interface FinishedMatchResult {
  p1Name: string;
  p2Name: string;
  winnerName: string;
  isRetired: boolean;
  score: string;
  matchId?: string;
  tournamentName?: string;
}

export interface PlayerInjuryAlert {
  playerName: string;
  hasIssue: boolean;
  headline: string;
  details: string;
  severity: 'high' | 'medium' | 'low';
  impactPercentage: number;
  source?: string;
  timestamp?: string;
}

export interface TennisMatch {
  id: string;
  tournament: string;
  category: 'Grand Slam' | 'ATP 1000' | 'ATP 500' | 'ATP 250' | 'WTA 1000' | 'WTA 500' | string;
  tour?: 'ATP' | 'WTA';
  surface: 'Hard' | 'Clay' | 'Grass' | 'Indoor Hard';
  court: string;
  round: string;
  status: 'live' | 'scheduled' | 'finished';
  scheduledTime: string;
  isoDate?: string;
  player1: PlayerProfile;
  player2: PlayerProfile;
  courtConditions?: CourtConditions;
  liveScore?: LiveScore;
  h2h: H2HData;
  aiPrediction: AIPrediction;
  userFeedback: PredictionFeedback;
  feedbackTimestamp?: string;
  actualWinnerId?: string;
  actualWinnerName?: string;
  finalScore?: string;
  autoValidated?: boolean;
  injuryAlert?: PlayerInjuryAlert;
  dataSource: 'ESPN Live API' | 'ATP/WTA Official Feed' | 'Circuit Real Feed';
  dataQuality?: DataQualityLevel;
  isPostponed?: boolean;
  statusDetail?: string;
}

export function getMatchCircuit(match: TennisMatch): 'ATP' | 'WTA' {
  if (match.tour) return match.tour;
  const combined = `${match.tournament} ${match.category}`.toLowerCase();
  if (combined.includes('wta') || combined.includes('women') || combined.includes('wuhan') || combined.includes('femenino')) {
    return 'WTA';
  }
  return 'ATP';
}

export interface ModelWeights {
  surfaceH2H: number;            // H2H específico en esta superficie
  fatigueRest: number;           // Cansancio / desgaste acumulado
  returnPressure: number;        // Presión al resto y 2º saque
  serveMetrics: number;          // 1er servicio y aces
  surfaceWinRate: number;        // % victorias en la superficie
  ranking: number;               // Diferencial de ranking ATP/WTA
  recentForm: number;            // Racha últimos 10 encuentros
  handMatchup: number;           // Dinámica zurdo vs diestro
  courtPace: number;             // Velocidad de pista
  tournamentStakes: number;      // Puntos a defender y ATP Finals
  
  // 5 New Advanced Predictor Weights
  surfaceElo: number;            // 1. Elo Rating específico por superficie
  breakPointClutch: number;      // 2. Factor 'Clutch' en bolas de break
  restDays: number;              // 3. Gap de descanso y viaje intercontinental
  weatherSensitivity: number;    // 4. Sensibilidad a viento, humedad y altitud
  liveMomentum: number;          // 5. Inercia de juego y momentum reciente

  learningRate: number;
  iterationsCount: number;
  miniBatchCount?: number;
  accumulatedGradients?: Record<string, number>;
  lastUpdated: string;
}

export interface FeedbackLogEntry {
  id: string;
  matchId: string;
  matchTitle: string;
  predictedWinner: string;
  actualWinner: string;
  outcome: 'hit' | 'miss' | 'void';
  confidence: number;
  timestamp: string;
  weightsBefore: ModelWeights;
  weightsAfter: ModelWeights;
  notes?: string;
  autoValidated?: boolean;
  isTop5?: boolean;
  circuit?: 'ATP' | 'WTA';
}

export interface PushNotificationSettings {
  enabled: boolean;
  // Timing & Advance
  advanceMinutes: number;           // 0, 5, 10, 15, 30, 60 min antes
  matchStart: boolean;             // Al comenzar el primer servicio
  notifyOnLiveStart?: boolean;     // Cuando pasa a estar en directo
  notifyOnFinish: boolean;         // Al finalizar con resultado y verificación
  notifyOnCancellation: boolean;   // Si se suspende, llueve o hay retiro
  notifyOnInjuryAlert?: boolean;   // Cuando el rastreo en internet detecta lesión médica
  // Threshold & Filters
  highConfidenceOnly: boolean;     // Solo partidos de alta confianza
  confidenceThreshold: number;     // Umbral numérico (ej: 70%)
  liveScoreChanges: boolean;       // Cambios de set o quiebres clave
  requestFeedbackOnFinish: boolean;
  soundEnabled: boolean;
  autoValidationEnabled: boolean;  // Auto-calibrar y validar modelo automáticamente al terminar
  // Frecuencia y horarios de revisión automática
  checkFrequency?: number;         // Veces al día a revisar cuotas (ej: 1, 2, 3, 4, 5)
  checkHours?: string[];           // Horas del día programadas en formato HH:mm (ej: ["10:00", "16:00", "22:00"])
  userTimeZone?: string;           // Zona horaria del dispositivo del usuario (ej: "America/Bogota")
  scheduleUpdatedAt?: string;      // Timestamp de última modificación de horarios para permitir re-disparo inmediato
  clientUpdatedAtMs?: number;      // Epoch ms del reloj real del dispositivo al guardar el horario
  serverSavedAtMs?: number;        // Epoch ms del servidor al persistir el horario
  lastExecutedSlots?: Record<string, string>; // Registro de slots HH:mm ya ejecutados en la fecha actual
}

export interface ApiConfigSettings {
  preferredProvider: 'auto_live' | 'espn' | 'custom';
  customApiKey: string;
  customApiUrl: string;
  autoRefreshIntervalSeconds: number;
}

export interface ShadowBet {
  matchId: string;
  playerName: string;
  opponentName: string;
  odd: number;
  kellyUnits: number;
  date: string;
  status: 'pending' | 'won' | 'lost' | 'void';
  profit: number;
  modelProb?: number;
  pinnacleFairOdd?: number;
  pinnacleFairProb?: number;
  pinnacleClosingOdd?: number;
  pinnacleClosingProb?: number;
  pinnacleClosingUpdatedAt?: string;
  clvPercent?: number;
  hasPinnacleBenchmark?: boolean;
  edge?: number;
  bookmaker?: string;
  oddsSource?: string;
  dataQuality?: DataQualityLevel;
  isShadow?: boolean;
}

