import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_CORE_COEFFICIENTS,
  computeEloAdvantage,
  computeH2HAdvantage,
  computeRankingAdvantage,
  predictCoreProbability,
} from '../src/utils/corePredictionModel.js';
import {
  DEFAULT_MODEL_WEIGHTS,
  computeMatchPrediction,
} from '../src/utils/supervisedEngine.js';
import {
  buildRealPlayerProfile,
  getTourH2H,
  lookupHistoricalElo,
} from '../src/services/playerStatsService.js';
import {
  buildMatchOddsComparison,
  calculateEdge,
  calculateQuarterKellyStake,
  evaluateShadowGate,
  isBookmakerQuoteFresh,
  SHADOW_MIN_SETTLED_BETS,
  DEFAULT_RISK_PROFILE_SETTINGS,
  DEFAULT_SEMAPHORE_THRESHOLDS,
} from '../src/services/oddsService.js';
import { parseEspnRankingsEntries } from '../src/services/espnLiveService.js';
import { BettingEngine } from '../src/backtest/bettingEngine.js';
import { MetricsCalculator } from '../src/backtest/metricsCalculator.js';
import { computeBetProfit, computeClvPercent, computeShadowMetrics, mergeShadowBets } from '../src/utils/betProfit.js';
import { ShadowBet, TennisMatch } from '../src/types/tennis.js';

function makeTestMatch(overrides: Partial<TennisMatch> = {}): TennisMatch {
  const p1 = buildRealPlayerProfile('Jannik Sinner', 1, 'Hard', {
    rank: 1,
    points: 11000,
    country: 'Italy',
    countryCode: 'ITA',
  });
  const p2 = buildRealPlayerProfile('Carlos Alcaraz', 2, 'Hard', {
    rank: 2,
    points: 8500,
    country: 'Spain',
    countryCode: 'ESP',
  });
  const base: TennisMatch = {
    id: 'test-match-1',
    tournament: 'ATP Finals',
    category: 'ATP 1000',
    tour: 'ATP',
    surface: 'Hard',
    court: 'Center Court',
    round: 'Final',
    status: 'scheduled',
    scheduledTime: 'Hoy',
    player1: p1,
    player2: p2,
    h2h: getTourH2H(p1, p2, 'Hard'),
    aiPrediction: {
      predictedWinnerId: p1.id,
      winProbability: 50,
      confidenceTier: 'moderate',
      expectedSets: '2 - 1',
      keyFactors: [],
      tacticalAnalysis: '',
      featureContributions: {},
    },
    userFeedback: 'pending',
    dataSource: 'ESPN Live API',
    ...overrides,
  };
  const pred = computeMatchPrediction(base, DEFAULT_MODEL_WEIGHTS);
  return { ...base, dataQuality: pred.dataQuality, aiPrediction: pred };
}

test('corePredictionModel is symmetric under player swap and monotonic with Elo/Rank', () => {
  const fAB = {
    surfaceEloAdv: computeEloAdvantage(2150, 1950, 400),
    overallEloAdv: computeEloAdvantage(2140, 1960, 400),
    rankingAdv: computeRankingAdvantage(1, 20),
    surfaceWinRateAdv: 0.2,
    recentFormAdv: 0.15,
    h2hAdv: computeH2HAdvantage(4, 1, 3, 1),
    fatigueRestAdv: 0.1,
  };
  const fBA = {
    surfaceEloAdv: -fAB.surfaceEloAdv,
    overallEloAdv: -fAB.overallEloAdv,
    rankingAdv: -fAB.rankingAdv,
    surfaceWinRateAdv: -fAB.surfaceWinRateAdv,
    recentFormAdv: -fAB.recentFormAdv,
    h2hAdv: -fAB.h2hAdv,
    fatigueRestAdv: -fAB.fatigueRestAdv,
  };

  const resAB = predictCoreProbability(fAB, DEFAULT_CORE_COEFFICIENTS);
  const resBA = predictCoreProbability(fBA, DEFAULT_CORE_COEFFICIENTS);

  assert.ok(resAB.p1Prob > 0.65, `Expected strong favorite > 0.65, got ${resAB.p1Prob}`);
  assert.ok(Math.abs(resAB.p1Prob + resBA.p1Prob - 1.0) < 1e-9, 'Model must be symmetric');
});

test('unknown players have ZERO hash-fabricated stats, Elo, or synthetic H2H', () => {
  const unknown1 = buildRealPlayerProfile('Jan Kumstat', undefined, 'Hard');
  const unknown2 = buildRealPlayerProfile('Pierluigi Basile', undefined, 'Hard');

  assert.equal(unknown1.stats.rank, 0);
  assert.equal(unknown1.stats.hasRealRank, false);
  assert.equal(unknown1.stats.surfaceElo, undefined);
  assert.equal(unknown1.stats.hoursOnCourtLast3Days, undefined);
  assert.equal(unknown1.stats.breakPointClutch, undefined);

  const h2h = getTourH2H(unknown1, unknown2, 'Hard');
  assert.equal(h2h.p1Wins, 0);
  assert.equal(h2h.p2Wins, 0);
  assert.equal(h2h.isVerified, false);

  const match = makeTestMatch({ player1: unknown1, player2: unknown2, h2h });
  assert.equal(match.aiPrediction.dataQuality, 'estimated');
  assert.equal(match.aiPrediction.confidenceTier, 'moderate');
});

test('buildMatchOddsComparison blocks APOSTAR on estimated data, model_approx, finished matches, and >7% edge', () => {
  // 1. Estimated / incomplete data blocked even with live odds
  const u1 = buildRealPlayerProfile('Unknown Player A', undefined, 'Hard');
  const u2 = buildRealPlayerProfile('Unknown Player B', undefined, 'Hard');
  const estMatch = makeTestMatch({ player1: u1, player2: u2, h2h: getTourH2H(u1, u2, 'Hard') });

  const compEst = buildMatchOddsComparison(
    estMatch,
    [
      { key: 'pinnacle', name: 'Pinnacle', p1: 2.3, p2: 1.7 },
      { key: 'bet365', name: 'Bet365', p1: 2.35, p2: 1.65 },
    ],
    true,
    'The Odds API',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS
  );
  assert.equal(compEst.bestOptionP1.status, 'NO_APOSTAR');
  assert.equal(compEst.bestOptionP2.status, 'NO_APOSTAR');
  assert.equal(compEst.bestOptionP1.kellyStakeUnits, 0);

  // 2. Verified match with model_approx blocked
  const verifiedMatch = makeTestMatch();
  assert.equal(verifiedMatch.aiPrediction.dataQuality, 'verified');

  const compApprox = buildMatchOddsComparison(
    verifiedMatch,
    [{ key: 'model_approx', name: 'Cuota estimada', p1: 1.5, p2: 2.7 }],
    false,
    'Cuota estimada del modelo',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'model_approx'
  );
  assert.equal(compApprox.bestOptionP1.status, 'NO_APOSTAR');
  assert.equal(compApprox.bestOptionP2.status, 'NO_APOSTAR');

  // 3. Verified match with finished status blocked
  const finishedMatch = makeTestMatch({ status: 'finished' });
  const compFin = buildMatchOddsComparison(
    finishedMatch,
    [{ key: 'pinnacle', name: 'Pinnacle', p1: 1.9, p2: 1.95 }],
    true,
    'The Odds API',
    1000
  );
  assert.equal(compFin.bestOptionP1.status, 'NO_APOSTAR');
  assert.equal(compFin.bestOptionP2.status, 'NO_APOSTAR');
});

test('Edge, Vig Removal, and 1/4 Kelly staking math behave accurately', () => {
  const edge = calculateEdge(60, 2.0);
  assert.equal(edge, 10.0);

  const stake = calculateQuarterKellyStake(60, 2.0, 1000);
  // Full Kelly = (1*0.6 - 0.4)/1 = 0.20, 1/4 Kelly = 0.05, capped at MAX_STAKE_PERCENT = 0.03 -> 30u
  assert.equal(stake.percent, 3.0);
  assert.equal(stake.units, 30.0);

  const engine = new BettingEngine(1000, { minExpectedValue: 0.042, maxExpectedValue: 0.07 });
  const vig = engine.removeVig(1.91, 1.91);
  assert.equal(vig.fairOdds1, 2.0);
  assert.equal(vig.fairOdds2, 2.0);

  // Edge > 7% must be rejected by BettingEngine (matching live oddsService)
  const rejectedHighEv = engine.evaluateBet(0.75, 0.25, 2.0, 2.0, true, false);
  assert.equal(rejectedHighEv.hasValue, false);

  // Retired match must settle as void (0 profit/loss)
  const voidBet = engine.evaluateBet(0.53, 0.47, 2.0, 1.9, true, true);
  assert.equal(voidBet.hasValue, true);
  assert.equal(voidBet.profitUnits, 0);
  assert.equal(engine.getBankroll(), 1000);
});

test('Shadow bet profit settlement and merge deduplication handle won, lost, and void accurately', () => {
  const bet: ShadowBet = {
    matchId: 'espn-999',
    playerName: 'Jannik Sinner',
    opponentName: 'Taylor Fritz',
    odd: 1.85,
    kellyUnits: 20,
    date: '2026-12-14T10:00:00.000Z',
    status: 'pending',
    profit: 0,
    modelProb: 62.5,
    isShadow: true,
  };

  assert.equal(Math.round(computeBetProfit(bet, 'Jannik Sinner') * 100) / 100, 17);
  assert.equal(computeBetProfit(bet, 'Taylor Fritz'), -20);
  assert.equal(computeBetProfit(bet, 'void'), 0);

  const settled: ShadowBet = { ...bet, status: 'won', profit: 17 };
  const merged = mergeShadowBets([bet], [settled]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].status, 'won');
  assert.equal(merged[0].profit, 17);
});

test('parseEspnRankingsEntries never fabricates rank 50 for missing/invalid current rank', () => {
  const map = parseEspnRankingsEntries(
    [
      { current: 1, points: 11000, athlete: { displayName: 'Jannik Sinner', citizenshipCountry: 'Italy' } },
      { current: undefined, points: undefined, athlete: { displayName: 'Unranked Prospect' } },
      { current: 0, points: 0, athlete: { displayName: 'Zero Rank Player' } },
      { current: null, athlete: { displayName: 'Null Rank Player' } },
    ],
    'ATP Tour'
  );

  assert.equal(map.get('jannik sinner')?.rank, 1);
  assert.equal(map.has('unranked prospect'), false);
  assert.equal(map.has('zero rank player'), false);
  assert.equal(map.has('null rank player'), false);

  // Confirm downstream player profile does NOT receive fake rank 50 or hasRealRank: true
  const p = buildRealPlayerProfile('Unranked Prospect', undefined, 'Hard', map.get('unranked prospect'));
  assert.equal(p.stats.rank, 0);
  assert.equal(p.stats.hasRealRank, false);
});

test('Shadow Mode hard gate blocks APOSTAR until >=50 settled bets with positive profit while preserving shadow candidate', () => {
  const match = makeTestMatch();
  const isP1Fav = match.aiPrediction.predictedWinnerId === match.player1.id;
  const favProb = match.aiPrediction.winProbability / 100;
  // Construct real live odds that yield ~+5.5% probability-point edge (inside 4.2%-7.0% green zone)
  const targetFavOdd = Math.round((1 / Math.max(0.15, favProb - 0.055)) * 100) / 100;
  const targetDogOdd = Math.round((1 / Math.max(0.15, 1.04 - 1 / targetFavOdd)) * 100) / 100;
  const bookies = [
    { key: 'pinnacle', name: 'Pinnacle', p1: isP1Fav ? targetFavOdd : targetDogOdd, p2: isP1Fav ? targetDogOdd : targetFavOdd },
    { key: 'bet365', name: 'Bet365', p1: isP1Fav ? targetFavOdd : targetDogOdd, p2: isP1Fav ? targetDogOdd : targetFavOdd },
  ];

  // 1. Default / <50 settled bets: MUST block real APOSTAR and set real stake to 0, while flagging shadow candidate
  const lockedComp = buildMatchOddsComparison(
    match,
    bookies,
    true,
    'The Odds API (2 casas)',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'the_odds_api',
    []
  );
  const lockedFavOpt = isP1Fav ? lockedComp.bestOptionP1 : lockedComp.bestOptionP2;
  assert.equal(lockedComp.shadowGate?.isLocked, true);
  assert.equal(lockedFavOpt.status, 'NO_APOSTAR');
  assert.equal(lockedFavOpt.kellyStakeUnits, 0);
  assert.equal(lockedFavOpt.isShadowCandidate, true);
  assert.ok((lockedFavOpt.shadowKellyStakeUnits ?? 0) > 0, 'Simulated shadow stake must remain positive for bot logging');

  // 2. 50 settled bets with NEGATIVE profit: MUST stay locked
  const losing50: ShadowBet[] = Array.from({ length: SHADOW_MIN_SETTLED_BETS }, (_, idx) => ({
    matchId: `loss-${idx}`,
    playerName: 'A',
    opponentName: 'B',
    odd: 2.0,
    kellyUnits: 10,
    date: '2026-12-01T00:00:00.000Z',
    status: idx < 20 ? 'won' : 'lost',
    profit: idx < 20 ? 10 : -10,
  }));
  assert.equal(evaluateShadowGate(losing50).isLocked, true);

  // 3. 50 settled bets with POSITIVE profit: MUST unlock real APOSTAR
  const winning50: ShadowBet[] = Array.from({ length: SHADOW_MIN_SETTLED_BETS }, (_, idx) => ({
    matchId: `win-${idx}`,
    playerName: 'A',
    opponentName: 'B',
    odd: 2.0,
    kellyUnits: 10,
    date: '2026-12-01T00:00:00.000Z',
    status: idx < 30 ? 'won' : 'lost',
    profit: idx < 30 ? 10 : -10,
  }));
  const unlockedComp = buildMatchOddsComparison(
    match,
    bookies,
    true,
    'The Odds API (2 casas)',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'the_odds_api',
    winning50
  );
  const unlockedFavOpt = isP1Fav ? unlockedComp.bestOptionP1 : unlockedComp.bestOptionP2;
  assert.equal(unlockedComp.shadowGate?.isLocked, false);
  assert.equal(unlockedFavOpt.status, 'APOSTAR');
  assert.ok(unlockedFavOpt.kellyStakeUnits > 0);
});

test('computeShadowMetrics calculates live Brier Score (Model vs Pinnacle) and calibration strictly on settled bets', () => {
  const sample: ShadowBet[] = [
    // Settled WON with real Pinnacle benchmark: model 70% -> err^2 = 0.09, pin 60% -> err^2 = 0.16
    {
      matchId: 'm1',
      playerName: 'A',
      opponentName: 'B',
      odd: 1.75,
      kellyUnits: 10,
      date: '2026-12-10T00:00:00.000Z',
      status: 'won',
      profit: 7.5,
      modelProb: 70,
      pinnacleFairProb: 60,
      pinnacleFairOdd: 1.67,
      hasPinnacleBenchmark: true,
    },
    // Settled LOST with real Pinnacle benchmark: model 70% -> err^2 = 0.49, pin 60% -> err^2 = 0.36
    {
      matchId: 'm2',
      playerName: 'C',
      opponentName: 'D',
      odd: 1.75,
      kellyUnits: 10,
      date: '2026-12-11T00:00:00.000Z',
      status: 'lost',
      profit: -10,
      modelProb: 70,
      pinnacleFairProb: 60,
      pinnacleFairOdd: 1.67,
      hasPinnacleBenchmark: true,
    },
    // Settled WON WITHOUT real Pinnacle (must count in modelBrier, NOT pinnacleSampleCount)
    {
      matchId: 'm3',
      playerName: 'E',
      opponentName: 'F',
      odd: 2.0,
      kellyUnits: 10,
      date: '2026-12-12T00:00:00.000Z',
      status: 'won',
      profit: 10,
      modelProb: 55,
      hasPinnacleBenchmark: false,
    },
    // Pending & void MUST be excluded from Brier and calibration
    {
      matchId: 'm4',
      playerName: 'G',
      opponentName: 'H',
      odd: 1.8,
      kellyUnits: 10,
      date: '2026-12-13T00:00:00.000Z',
      status: 'pending',
      profit: 0,
      modelProb: 85,
      pinnacleFairProb: 80,
      hasPinnacleBenchmark: true,
    },
    {
      matchId: 'm5',
      playerName: 'I',
      opponentName: 'J',
      odd: 1.8,
      kellyUnits: 10,
      date: '2026-12-13T00:00:00.000Z',
      status: 'void',
      profit: 0,
      modelProb: 85,
      pinnacleFairProb: 80,
      hasPinnacleBenchmark: true,
    },
  ];

  const metrics = computeShadowMetrics(sample, 1000);
  assert.equal(metrics.settledCount, 3);
  assert.equal(metrics.pending, 1);
  assert.equal(metrics.voided, 1);
  assert.equal(metrics.pinnacleSampleCount, 2);
  // Apples-to-apples on m1+m2: model mean = (0.09+0.49)/2 = 0.29; pinnacle mean = (0.16+0.36)/2 = 0.26
  assert.equal(metrics.modelBrierOnPinnacleSample, 0.29);
  assert.equal(metrics.pinnacleBrier, 0.26);
  // Overall model Brier across m1, m2, m3: (0.09 + 0.49 + 0.2025) / 3 = 0.2608
  assert.equal(metrics.modelBrier, 0.2608);

  const bin70 = metrics.calibrationBins.find((b) => b.label === '70% - 80%');
  assert.equal(bin70?.count, 2);
  assert.equal(bin70?.actualWinRate, 50);
  const bin80 = metrics.calibrationBins.find((b) => b.label === '80%+');
  assert.equal(bin80?.count, 0);
});

test('isBookmakerQuoteFresh rejects stale (>6h) and missing/invalid timestamps, flags >7% edge out-of-range, and blocks unresolved >20% bookmaker disagreement', () => {
  const now = Date.parse('2026-12-14T18:00:00.000Z');
  assert.equal(isBookmakerQuoteFresh('2026-12-14T16:30:00.000Z', now), true);
  assert.equal(isBookmakerQuoteFresh('2026-12-14T08:00:00.000Z', now), false);
  assert.equal(isBookmakerQuoteFresh(undefined, now), false);
  assert.equal(isBookmakerQuoteFresh('', now), false);
  assert.equal(isBookmakerQuoteFresh('not-a-date', now), false);

  const match = makeTestMatch();
  const winning50: ShadowBet[] = Array.from({ length: SHADOW_MIN_SETTLED_BETS }, (_, idx) => ({
    matchId: `w-${idx}`,
    playerName: 'A',
    opponentName: 'B',
    odd: 2.0,
    kellyUnits: 10,
    date: '2026-12-01T00:00:00.000Z',
    status: idx < 30 ? 'won' : 'lost',
    profit: idx < 30 ? 10 : -10,
  }));

  // Extreme edge (>7%) must flag isEdgeOutOfRange and force NO_APOSTAR even with unlocked shadow gate
  const outOfRangeComp = buildMatchOddsComparison(
    match,
    [
      { key: 'pinnacle', name: 'Pinnacle', p1: 3.5, p2: 1.35 },
      { key: 'bet365', name: 'Bet365', p1: 3.5, p2: 1.35 },
    ],
    true,
    'The Odds API (2 casas)',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'the_odds_api',
    winning50
  );
  assert.equal(outOfRangeComp.bestOptionP1.isEdgeOutOfRange, true);
  assert.equal(outOfRangeComp.bestOptionP1.status, 'NO_APOSTAR');

  // Unresolved >20% disagreement between 2 non-Pinnacle bookmakers must block APOSTAR
  const disagreeComp = buildMatchOddsComparison(
    match,
    [
      { key: 'bet365', name: 'Bet365', p1: 1.5, p2: 2.6 },
      { key: 'draftkings', name: 'DraftKings', p1: 2.2, p2: 1.7 },
    ],
    true,
    'The Odds API (2 casas)',
    1000,
    undefined,
    DEFAULT_RISK_PROFILE_SETTINGS,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'the_odds_api',
    winning50
  );
  assert.equal(disagreeComp.bestOptionP1.status, 'NO_APOSTAR');
  assert.equal(disagreeComp.bestOptionP2.status, 'NO_APOSTAR');
});

test('buildMatchOddsComparison evaluates risk profile using the same consensus odd it stores and computes edge from', () => {
  const match = makeTestMatch();
  const isP1Fav = match.aiPrediction.predictedWinnerId === match.player1.id;
  const favProb = match.aiPrediction.winProbability;
  const minFavOdd = Math.round((1 / Math.max(0.15, favProb / 100 - 0.055)) * 100) / 100;
  // Choose two close non-outlier bookies where avg is inside maxOdd (minFavOdd + 0.05),
  // while the higher single bookie exceeds maxOdd.
  const maxOddLimit = Math.round((minFavOdd + 0.03) * 100) / 100;
  const lowOdd = Math.round((minFavOdd - 0.02) * 100) / 100;
  const highOdd = Math.round((minFavOdd + 0.06) * 100) / 100; // avg = minFavOdd + 0.02 <= maxOddLimit, highOdd > maxOddLimit
  const oppOdd = Math.round((1 / Math.max(0.15, 1.04 - 1 / minFavOdd)) * 100) / 100;

  const winning50: ShadowBet[] = Array.from({ length: SHADOW_MIN_SETTLED_BETS }, (_, idx) => ({
    matchId: `c-${idx}`,
    playerName: 'A',
    opponentName: 'B',
    odd: 2.0,
    kellyUnits: 10,
    date: '2026-12-01T00:00:00.000Z',
    status: idx < 30 ? 'won' : 'lost',
    profit: idx < 30 ? 10 : -10,
  }));

  const risk = {
    ...DEFAULT_RISK_PROFILE_SETTINGS,
    activeMode: 'value_puro' as const,
    valuePuro: {
      minEdge: 4.2,
      minOdd: 1.01,
      maxOdd: maxOddLimit,
    },
  };

  const comp = buildMatchOddsComparison(
    match,
    [
      { key: 'pinnacle', name: 'Pinnacle', p1: isP1Fav ? lowOdd : oppOdd, p2: isP1Fav ? oppOdd : lowOdd },
      { key: 'bet365', name: 'Bet365', p1: isP1Fav ? highOdd : oppOdd, p2: isP1Fav ? oppOdd : highOdd },
    ],
    true,
    'The Odds API (2 casas)',
    1000,
    undefined,
    risk,
    DEFAULT_SEMAPHORE_THRESHOLDS,
    undefined,
    'the_odds_api',
    winning50
  );

  const favOpt = isP1Fav ? comp.bestOptionP1 : comp.bestOptionP2;
  assert.ok(favOpt.odd <= maxOddLimit, `Expected consensus odd ${favOpt.odd} <= ${maxOddLimit}`);
  assert.equal(favOpt.satisfiesActiveProfile, true);
  assert.equal(favOpt.status, 'APOSTAR');
});

test('CLV calculation, closing snapshot merge, and shadow avgClvPercent work accurately', () => {
  assert.equal(computeClvPercent(2.0, 1.9), 5.3);
  assert.equal(computeClvPercent(1.8, 2.0), -10);
  assert.equal(computeClvPercent(1.8, undefined), null);

  const open: ShadowBet = {
    matchId: 'clv-1',
    playerName: 'Jannik Sinner',
    opponentName: 'Carlos Alcaraz',
    odd: 2.0,
    kellyUnits: 15,
    date: '2026-12-20T10:00:00.000Z',
    status: 'pending',
    profit: 0,
    pinnacleClosingOdd: 1.95,
    pinnacleClosingUpdatedAt: '2026-12-20T11:00:00.000Z',
    clvPercent: computeClvPercent(2.0, 1.95) ?? undefined,
  };
  const closer: ShadowBet = {
    ...open,
    pinnacleClosingOdd: 1.85,
    pinnacleClosingUpdatedAt: '2026-12-20T13:30:00.000Z',
    clvPercent: computeClvPercent(2.0, 1.85) ?? undefined,
  };

  const merged = mergeShadowBets([open], [closer]);
  assert.equal(merged[0].pinnacleClosingOdd, 1.85);
  assert.equal(merged[0].clvPercent, 8.1);

  const metrics = computeShadowMetrics(merged, 1000);
  assert.equal(metrics.clvSampleCount, 1);
  assert.equal(metrics.avgClvPercent, 8.1);
});

test('lookupHistoricalElo returns real ATP ratings for known tour players and undefined for unknowns', () => {
  const sinner = lookupHistoricalElo('Jannik Sinner');
  assert.ok(sinner && sinner.overall > 1500 && sinner.matchesPlayed >= 10);
  assert.equal(lookupHistoricalElo('Jan Kumstat'), undefined);

  const baseMs = Date.parse('2026-12-20T18:00:00.000Z');
  const prevMs = baseMs - 2.5 * 24 * 60 * 60 * 1000;
  const prof = buildRealPlayerProfile(
    'Jannik Sinner',
    1,
    'Hard',
    undefined,
    { matches: 1, sets: 2, hours: 1.4, lastMatchMs: prevMs },
    baseMs
  );
  assert.equal(prof.stats.restDays, 2.5);
  assert.equal(prof.stats.surfaceElo, sinner.hard);
});

test('MetricsCalculator computes surface breakdown and out-of-sample Platt scaling', () => {
  const makePred = (surface: 'Hard' | 'Clay', prob: number, p1Won: boolean): any => ({
    match: {
      surface,
      winner: p1Won ? 'A' : 'B',
      player1: 'A',
      player2: 'B',
    },
    p1WinProb: prob,
    marketOddsP1: 1.9,
    marketOddsP2: 1.95,
    hasValue: true,
    stakeUnits: 10,
    profitUnits: p1Won ? 9 : -10,
    won: p1Won,
  });

  const breakdown = MetricsCalculator.calculateSurfaceBreakdown([
    makePred('Hard', 0.65, true),
    makePred('Clay', 0.65, false),
  ]);
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown.find((b) => b.surface === 'Hard')?.roi, 90);
  assert.equal(breakdown.find((b) => b.surface === 'Clay')?.roi, -100);

  const samples = Array.from({ length: 160 }, (_, i) => ({
    predictedProb: i % 2 === 0 ? 0.8 : 0.2,
    actuallyWon: i % 2 === 0 ? i % 10 !== 0 : i % 10 === 1,
  }));
  const platt = MetricsCalculator.evaluatePlattScalingOutOfSample(samples);
  assert.equal(platt.sampleCount, 80);
  assert.ok(Number.isFinite(platt.brierBefore) && Number.isFinite(platt.brierAfter));
});

