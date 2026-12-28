/**
 * Backtesting Module - Type Definitions
 * Designed strictly for historical validation using tennis-data.co.uk data.
 */

export interface RawMatchRecord {
  Date: string | number;
  Tournament?: string;
  Location?: string;
  Series?: string;
  Court?: string;
  Surface?: string;
  Round?: string;
  Winner: string;
  Loser: string;
  WRank?: number | string;
  LRank?: number | string;
  WPts?: number | string;
  LPts?: number | string;
  W1?: number | string;
  L1?: number | string;
  W2?: number | string;
  L2?: number | string;
  W3?: number | string;
  L3?: number | string;
  Wsets?: number | string;
  Lsets?: number | string;
  Comment?: string;
  B365W?: number | string;
  B365L?: number | string;
  PSW?: number | string;
  PSL?: number | string;
  MaxW?: number | string;
  MaxL?: number | string;
  AvgW?: number | string;
  AvgL?: number | string;
  [key: string]: any;
}

export interface NormalizedMatch {
  id: string;
  date: Date;
  dateStr: string;
  year: number;
  tournament: string;
  surface: 'Hard' | 'Clay' | 'Grass' | 'Carpet';
  round: string;
  player1: string; // Winner in historical record
  player2: string; // Loser in historical record
  winner: string;
  loser: string;
  p1Rank: number;
  p2Rank: number;
  comment: string;
  isRetired: boolean;
  odds: {
    pinnacle: { p1: number; p2: number } | null;
    bet365: { p1: number; p2: number } | null;
    best: { p1: number; p2: number } | null;
    avg: { p1: number; p2: number } | null;
  };
}

export interface PlayerStatsState {
  name: string;
  overallElo: number;
  surfaceElo: Record<'Hard' | 'Clay' | 'Grass' | 'Carpet', number>;
  matchesPlayed: number;
  careerWins: number;
  careerSurfaceWins: Record<'Hard' | 'Clay' | 'Grass' | 'Carpet', number>;
  careerSurfaceMatches: Record<'Hard' | 'Clay' | 'Grass' | 'Carpet', number>;
  recentForm: boolean[]; // true = win, false = loss (up to last 10 matches)
  lastMatchDate: Date | null;
}

export interface MatchFeatures {
  // Elo features
  p1OverallElo: number;
  p2OverallElo: number;
  overallEloAdv: number; // in [-1, 1]
  p1SurfaceElo: number;
  p2SurfaceElo: number;
  surfaceEloAdv: number; // in [-1, 1]

  // Form features (last 10)
  p1FormWinRate: number;
  p2FormWinRate: number;
  recentFormAdv: number; // in [-1, 1]

  // Head-to-Head features
  h2hP1Wins: number;
  h2hP2Wins: number;
  h2hSurfaceP1Wins: number;
  h2hSurfaceP2Wins: number;
  h2hAdv: number; // in [-1, 1]

  // Rest days
  p1RestDays: number;
  p2RestDays: number;
  restDaysAdv: number; // in [-1, 1]

  // Surface historical win rate
  p1SurfaceWinRate: number;
  p2SurfaceWinRate: number;
  surfaceWinRateAdv: number; // in [-1, 1]

  // Rank ratio
  p1Rank: number;
  p2Rank: number;
  rankAdv: number; // in [-1, 1]
}

export interface ModelPrediction {
  match: NormalizedMatch;
  features: MatchFeatures;
  // Modeled win probabilities
  p1WinProb: number;
  p2WinProb: number;
  predictedWinner: string;
  confidence: number;

  // Selected betting market
  marketOddsP1: number;
  marketOddsP2: number;
  fairOddsP1: number;
  fairOddsP2: number;

  // Value evaluation
  evP1: number;
  evP2: number;
  hasValue: boolean;
  valueSide: 'P1' | 'P2' | null;
  chosenOdds: number;
  chosenProb: number;
  chosenPlayer: string;
  won: boolean;

  // Kelly staking
  kellyStakeFraction: number;
  stakeUnits: number;
  profitUnits: number;
  bankrollBefore: number;
  bankrollAfter: number;
}

export interface CalibrationBin {
  binRange: string;
  minProb: number;
  maxProb: number;
  predictedAvg: number;
  empiricalWinRate: number;
  count: number;
  wins: number;
}

export interface YearlyMetrics {
  year: number;
  totalMatches: number;
  totalBets: number;
  winningBets: number;
  betWinRate: number;
  totalStaked: number;
  totalProfit: number;
  roi: number; // Percentage
  brierScore: number;
  maxDrawdown: number; // Percentage
}

export interface SurfaceMetrics {
  surface: string;
  totalMatches: number;
  totalBets: number;
  winningBets: number;
  betWinRate: number;
  totalStaked: number;
  totalProfit: number;
  roi: number;
  brierModel: number;
  brierBenchmark: number;
}

export interface PlattScalingSummary {
  a: number;
  b: number;
  sampleCount: number;
  brierBefore: number;
  brierAfter: number;
  deltaBrier: number;
  improved: boolean;
}

export interface BacktestReport {
  timestamp: string;
  parameters: {
    startYear: number;
    endYear: number;
    circuit: 'ATP' | 'WTA' | 'both';
    oddsSource: 'pinnacle' | 'bet365' | 'best';
    kellyFraction: number;
    initialBankroll: number;
    minExpectedValue: number;
    maxStakePercent: number;
  };
  overall: {
    totalEvaluatedMatches: number;
    totalBetsPlaced: number;
    bettingFrequencyPercent: number;
    accuracyOnBets: number;
    accuracyOverallFavorites: number;
    brierScoreModel: number;
    brierScoreBenchmarkOdds: number;
    initialBankroll: number;
    finalBankroll: number;
    totalStaked: number;
    netProfit: number;
    overallRoi: number;
    maxDrawdownPercent: number;
    sharpeRatioEstimate: number;
  };
  yearlyBreakdown: YearlyMetrics[];
  surfaceBreakdown?: SurfaceMetrics[];
  plattScaling?: PlattScalingSummary;
  calibrationCurve: CalibrationBin[];
  bankrollCurveSample: { matchIndex: number; date: string; bankroll: number }[];
}
