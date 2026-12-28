import { ShadowBet } from '../types/tennis.js';

export function computeBetProfit(bet: ShadowBet, winnerId: string): number {
  if (winnerId === 'hit' || winnerId === 'won') {
    return bet.kellyUnits * (bet.odd - 1);
  }
  if (winnerId === 'miss' || winnerId === 'lost') {
    return -bet.kellyUnits;
  }
  if (winnerId === 'void' || !winnerId) {
    return 0;
  }

  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

  const w = norm(winnerId);
  const p = norm(bet.playerName);
  const o = norm(bet.opponentName);
  if (p && (w === p || w.includes(p) || p.includes(w))) {
    return bet.kellyUnits * (bet.odd - 1);
  }
  if (o && (w === o || w.includes(o) || o.includes(w))) {
    return -bet.kellyUnits;
  }
  return 0;
}

/**
 * Closing Line Value (%): compares taken decimal odd against Pinnacle no-vig closing fair odd.
 * Positive CLV means the bet beat the closing market price.
 */
export function computeClvPercent(takenOdd?: number, closingFairOdd?: number): number | null {
  if (
    typeof takenOdd !== 'number' ||
    typeof closingFairOdd !== 'number' ||
    !Number.isFinite(takenOdd) ||
    !Number.isFinite(closingFairOdd) ||
    takenOdd <= 1.01 ||
    closingFairOdd <= 1.01
  ) {
    return null;
  }
  return Math.round(((takenOdd / closingFairOdd) - 1) * 1000) / 10;
}

function pickNewerClosingFields(a: ShadowBet, b: ShadowBet): Partial<ShadowBet> {
  const ta = a.pinnacleClosingUpdatedAt ? Date.parse(a.pinnacleClosingUpdatedAt) : 0;
  const tb = b.pinnacleClosingUpdatedAt ? Date.parse(b.pinnacleClosingUpdatedAt) : 0;
  const src = tb >= ta && tb > 0 ? b : ta > 0 ? a : null;
  if (!src) return {};
  return {
    pinnacleClosingOdd: src.pinnacleClosingOdd,
    pinnacleClosingProb: src.pinnacleClosingProb,
    pinnacleClosingUpdatedAt: src.pinnacleClosingUpdatedAt,
    clvPercent: src.clvPercent,
  };
}

export function mergeShadowBets(
  prev: ShadowBet[] = [],
  next: ShadowBet[] = []
): ShadowBet[] {
  const map = new Map<string, ShadowBet>();

  for (const bet of prev || []) {
    if (!bet || !bet.matchId) continue;
    map.set(bet.matchId, bet);
  }

  for (const bet of next || []) {
    if (!bet || !bet.matchId) continue;
    const existing = map.get(bet.matchId);
    if (!existing) {
      map.set(bet.matchId, bet);
      continue;
    }

    const closing = pickNewerClosingFields(existing, bet);
    if (bet.status !== 'pending' && existing.status === 'pending') {
      map.set(bet.matchId, { ...existing, ...bet, ...closing });
    } else if (bet.status === 'pending' && existing.status === 'pending') {
      map.set(bet.matchId, { ...bet, ...existing, ...closing });
    } else if (bet.status === 'pending' && existing.status !== 'pending') {
      map.set(bet.matchId, { ...bet, ...existing, ...closing });
    } else {
      map.set(bet.matchId, { ...existing, ...bet, ...closing });
    }
  }

  return Array.from(map.values()).slice(-500);
}

export interface ShadowCalibrationBin {
  label: string;
  minProb: number;
  maxProb: number;
  count: number;
  wins: number;
  avgPredicted: number;
  actualWinRate: number;
  gap: number;
}

export interface ShadowPerformanceMetrics {
  won: number;
  lost: number;
  pending: number;
  voided: number;
  settledCount: number;
  totalProfit: number;
  currentBankroll: number;
  roi: number;
  winRate: number;
  modelBrier: number | null;
  modelBrierCount: number;
  pinnacleBrier: number | null;
  modelBrierOnPinnacleSample: number | null;
  pinnacleSampleCount: number;
  marketBrier: number | null;
  marketSampleCount: number;
  avgClvPercent: number | null;
  clvSampleCount: number;
  calibrationBins: ShadowCalibrationBin[];
}

/**
 * Pure out-of-sample evaluation metrics over settled ShadowBet records (won/lost).
 * Pending and void bets are strictly excluded from Brier Score and calibration bins.
 * Pinnacle comparison is computed apples-to-apples ONLY on bets where real Pinnacle odds existed.
 */
export function computeShadowMetrics(
  shadowBets: ShadowBet[] = [],
  initialBankroll: number = 1000
): ShadowPerformanceMetrics {
  let won = 0;
  let lost = 0;
  let pending = 0;
  let voided = 0;
  let totalProfit = 0;

  let modelBrierSum = 0;
  let modelBrierCount = 0;

  let pinnacleBrierSum = 0;
  let modelOnPinnacleBrierSum = 0;
  let pinnacleSampleCount = 0;

  let marketBrierSum = 0;
  let marketSampleCount = 0;

  let clvSum = 0;
  let clvSampleCount = 0;

  const binDefs = [
    { label: '50% - 60%', minProb: 50, maxProb: 60 },
    { label: '60% - 70%', minProb: 60, maxProb: 70 },
    { label: '70% - 80%', minProb: 70, maxProb: 80 },
    { label: '80%+', minProb: 80, maxProb: 101 },
  ];
  const binAcc = binDefs.map((d) => ({ ...d, count: 0, wins: 0, predSum: 0 }));

  for (const bet of shadowBets || []) {
    if (bet.status !== 'void') {
      const clv =
        typeof bet.clvPercent === 'number' && Number.isFinite(bet.clvPercent)
          ? bet.clvPercent
          : computeClvPercent(bet.odd, bet.pinnacleClosingOdd);
      if (clv !== null) {
        clvSum += clv;
        clvSampleCount += 1;
      }
    }

    if (bet.status === 'won') {
      won += 1;
      totalProfit += Number.isFinite(bet.profit) ? bet.profit : 0;
    } else if (bet.status === 'lost') {
      lost += 1;
      totalProfit += Number.isFinite(bet.profit) ? bet.profit : 0;
    } else if (bet.status === 'void') {
      voided += 1;
      continue;
    } else {
      pending += 1;
      continue;
    }

    const y = bet.status === 'won' ? 1 : 0;
    const hasModelProb =
      typeof bet.modelProb === 'number' && Number.isFinite(bet.modelProb) && bet.modelProb > 0 && bet.modelProb < 100;

    if (hasModelProb) {
      const pModel = bet.modelProb! / 100;
      const err2 = (pModel - y) * (pModel - y);
      modelBrierSum += err2;
      modelBrierCount += 1;

      const bin = binAcc.find((b) => bet.modelProb! >= b.minProb && bet.modelProb! < b.maxProb);
      if (bin) {
        bin.count += 1;
        bin.wins += y;
        bin.predSum += bet.modelProb!;
      }

      if (
        bet.hasPinnacleBenchmark === true &&
        typeof bet.pinnacleFairProb === 'number' &&
        Number.isFinite(bet.pinnacleFairProb) &&
        bet.pinnacleFairProb > 0 &&
        bet.pinnacleFairProb < 100
      ) {
        const pPin = bet.pinnacleFairProb / 100;
        pinnacleBrierSum += (pPin - y) * (pPin - y);
        modelOnPinnacleBrierSum += err2;
        pinnacleSampleCount += 1;
      }
    }

    const marketProb =
      bet.hasPinnacleBenchmark === true &&
      typeof bet.pinnacleFairProb === 'number' &&
      bet.pinnacleFairProb > 0 &&
      bet.pinnacleFairProb < 100
        ? bet.pinnacleFairProb / 100
        : typeof bet.odd === 'number' && bet.odd > 1.01
        ? 1 / bet.odd
        : null;

    if (marketProb !== null) {
      marketBrierSum += (marketProb - y) * (marketProb - y);
      marketSampleCount += 1;
    }
  }

  const settledCount = won + lost;
  const winRate = settledCount > 0 ? (won / settledCount) * 100 : 0;
  const currentBankroll = initialBankroll + totalProfit;
  const roi = (totalProfit / initialBankroll) * 100;

  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const round1 = (n: number) => Math.round(n * 10) / 10;

  const calibrationBins: ShadowCalibrationBin[] = binAcc.map((b) => {
    const avgPredicted = b.count > 0 ? round1(b.predSum / b.count) : 0;
    const actualWinRate = b.count > 0 ? round1((b.wins / b.count) * 100) : 0;
    return {
      label: b.label,
      minProb: b.minProb,
      maxProb: b.maxProb,
      count: b.count,
      wins: b.wins,
      avgPredicted,
      actualWinRate,
      gap: b.count > 0 ? round1(actualWinRate - avgPredicted) : 0,
    };
  });

  return {
    won,
    lost,
    pending,
    voided,
    settledCount,
    totalProfit,
    currentBankroll,
    roi,
    winRate,
    modelBrier: modelBrierCount > 0 ? round4(modelBrierSum / modelBrierCount) : null,
    modelBrierCount,
    pinnacleBrier: pinnacleSampleCount > 0 ? round4(pinnacleBrierSum / pinnacleSampleCount) : null,
    modelBrierOnPinnacleSample:
      pinnacleSampleCount > 0 ? round4(modelOnPinnacleBrierSum / pinnacleSampleCount) : null,
    pinnacleSampleCount,
    marketBrier: marketSampleCount > 0 ? round4(marketBrierSum / marketSampleCount) : null,
    marketSampleCount,
    avgClvPercent: clvSampleCount > 0 ? Math.round((clvSum / clvSampleCount) * 100) / 100 : null,
    clvSampleCount,
    calibrationBins,
  };
}

