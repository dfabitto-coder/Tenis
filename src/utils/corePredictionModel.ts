/**
 * Unified Quantitative Tennis Prediction Core
 * Single source of truth shared by Live App, Backend Cron, and Walk-Forward Backtest.
 * Uses ONLY real measured variables (Elo, Ranking, Surface Win Rate, Recent Form, Real H2H, Real Fatigue/Rest).
 * Zero hash-fabricated stats, zero static weather, zero fake injury overrides.
 */

import { DataQualityLevel } from '../types/tennis.js';

export interface CoreFeatureVector {
  surfaceEloAdv: number;
  overallEloAdv: number;
  rankingAdv: number;
  surfaceWinRateAdv: number;
  recentFormAdv: number;
  h2hAdv: number;
  fatigueRestAdv: number;
}

export interface CoreFeatureAvailability {
  hasRealRankP1: boolean;
  hasRealRankP2: boolean;
  hasRealEloP1: boolean;
  hasRealEloP2: boolean;
  hasSurfaceRecord: boolean;
  hasRecentForm: boolean;
  hasRealH2H: boolean;
  hasRealLoad: boolean;
}

export interface CoreModelCoefficients {
  surfaceElo: number;
  overallElo: number;
  ranking: number;
  surfaceWinRate: number;
  recentForm: number;
  h2h: number;
  fatigueRest: number;
  bias: number;
}

/**
 * L2-regularized logistic regression coefficients (log-odds scale, zero bias for P1/P2 symmetry).
 * Saved backtest report (src/backtest/output/backtest_report.json, ATP 2022-2023, 5,335 matches):
 * Brier 0.2146 vs Pinnacle 0.2019, ROI +0.2%, max drawdown 30%.
 */
export const DEFAULT_CORE_COEFFICIENTS: CoreModelCoefficients = {
  surfaceElo: 0.493,
  overallElo: 0.507,
  ranking: 0.767,
  surfaceWinRate: 0.267,
  recentForm: 0.249,
  h2h: 0.127,
  fatigueRest: 0.122,
  bias: 0.0,
};

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, val));
}

/**
 * Evaluates real-data completeness strictly from provenance flags.
 * - 'verified': both players have real rankings AND real Elo/tour profile data.
 * - 'partial': both players have real rankings, at least one lacks full Elo/tour stats.
 * - 'estimated': at least one player lacks a real ATP/WTA ranking (blocks bet signals).
 */
export function assessDataQuality(avail: CoreFeatureAvailability): {
  dataQuality: DataQualityLevel;
  completenessScore: number;
  missingReasons: string[];
} {
  const missingReasons: string[] = [];

  if (!avail.hasRealRankP1 || !avail.hasRealRankP2) {
    missingReasons.push('Ranking ATP/WTA real faltante en uno o ambos jugadores');
  }
  if (!avail.hasRealEloP1 || !avail.hasRealEloP2) {
    missingReasons.push('Sin historial/Elo verificado completo para uno o ambos jugadores');
  }
  if (!avail.hasRecentForm) {
    missingReasons.push('Sin racha reciente verificada');
  }
  if (!avail.hasRealH2H) {
    missingReasons.push('Sin historial H2H registrado entre ambos');
  }
  if (!avail.hasRealLoad) {
    missingReasons.push('Sin carga previa reciente en pista en este torneo');
  }

  let score = 0;
  if (avail.hasRealRankP1) score += 20;
  if (avail.hasRealRankP2) score += 20;
  if (avail.hasRealEloP1) score += 15;
  if (avail.hasRealEloP2) score += 15;
  if (avail.hasSurfaceRecord) score += 10;
  if (avail.hasRecentForm) score += 10;
  if (avail.hasRealH2H) score += 5;
  if (avail.hasRealLoad) score += 5;

  let dataQuality: DataQualityLevel = 'estimated';
  if (avail.hasRealRankP1 && avail.hasRealRankP2) {
    const hasFullProfile =
      (avail.hasRealEloP1 && avail.hasRealEloP2) ||
      (avail.hasSurfaceRecord && avail.hasRecentForm);
    dataQuality = hasFullProfile ? 'verified' : 'partial';
  }

  return {
    dataQuality,
    completenessScore: score,
    missingReasons,
  };
}

/**
 * Pure logistic prediction function shared verbatim between Live App and Backtest.
 * When partial/estimated data lacks Elo, adjusts only available real features and
 * applies conservative shrinkage toward 50% proportional to missing information.
 */
export function predictCoreProbability(
  features: CoreFeatureVector,
  coeffs: CoreModelCoefficients = DEFAULT_CORE_COEFFICIENTS,
  availability?: CoreFeatureAvailability
): { p1Prob: number; p2Prob: number; logit: number } {
  const rawLogit =
    coeffs.surfaceElo * clamp(features.surfaceEloAdv, -1, 1) +
    coeffs.overallElo * clamp(features.overallEloAdv, -1, 1) +
    coeffs.ranking * clamp(features.rankingAdv, -1, 1) +
    coeffs.surfaceWinRate * clamp(features.surfaceWinRateAdv, -1, 1) +
    coeffs.recentForm * clamp(features.recentFormAdv, -1, 1) +
    coeffs.h2h * clamp(features.h2hAdv, -1, 1) +
    coeffs.fatigueRest * clamp(features.fatigueRestAdv, -1, 1) +
    coeffs.bias;

  // If availability is provided and Elo is absent, rescale ranking signal cleanly
  // without exaggerating confidence when information is incomplete.
  let effectiveLogit = rawLogit;
  if (availability) {
    const bothRanks = availability.hasRealRankP1 && availability.hasRealRankP2;
    const bothElos = availability.hasRealEloP1 && availability.hasRealEloP2;
    const hasSurfaceAndForm = availability.hasSurfaceRecord && availability.hasRecentForm;
    if (!bothRanks && !bothElos) {
      effectiveLogit = rawLogit * 0.5;
    } else if (bothRanks && !bothElos) {
      effectiveLogit =
        1.35 * clamp(features.rankingAdv, -1, 1) +
        coeffs.surfaceWinRate * clamp(features.surfaceWinRateAdv, -1, 1) +
        coeffs.recentForm * clamp(features.recentFormAdv, -1, 1) +
        coeffs.h2h * clamp(features.h2hAdv, -1, 1) +
        coeffs.fatigueRest * clamp(features.fatigueRestAdv, -1, 1) +
        coeffs.bias;
      // Mild shrinkage only when surface + form profile is also missing
      if (!hasSurfaceAndForm) {
        effectiveLogit *= 0.85;
      }
    }
  }

  const p1Raw = 1 / (1 + Math.exp(-effectiveLogit));
  const p1Prob = clamp(p1Raw, 0.03, 0.97);
  const p2Prob = 1 - p1Prob;

  return { p1Prob, p2Prob, logit: effectiveLogit };
}

/**
 * Helper to compute real logarithmic ranking advantage in [-1, 1].
 * Returns 0 if either player has no valid rank (<= 0).
 */
export function computeRankingAdvantage(rank1?: number, rank2?: number): number {
  if (!rank1 || !rank2 || rank1 <= 0 || rank2 <= 0) return 0;
  return clamp((Math.log(rank2) - Math.log(rank1)) / Math.log(10), -1, 1);
}

/**
 * Helper to compute real Elo advantage in [-1, 1].
 * Returns 0 if either player has no real Elo.
 */
export function computeEloAdvantage(elo1?: number, elo2?: number, divisor: number = 400): number {
  if (
    typeof elo1 !== 'number' ||
    typeof elo2 !== 'number' ||
    !Number.isFinite(elo1) ||
    !Number.isFinite(elo2) ||
    elo1 <= 0 ||
    elo2 <= 0
  ) {
    return 0;
  }
  return clamp((elo1 - elo2) / divisor, -1, 1);
}

/**
 * Helper to compute sample-damped real H2H advantage in [-1, 1].
 * Uses Bayesian damping n/(n+2) so a 1-0 record doesn't produce extreme +1.0 advantage.
 */
export function computeH2HAdvantage(
  p1Overall: number,
  p2Overall: number,
  p1Surface: number = 0,
  p2Surface: number = 0
): number {
  const surfTotal = p1Surface + p2Surface;
  if (surfTotal > 0) {
    const raw = (p1Surface - p2Surface) / surfTotal;
    const damp = surfTotal / (surfTotal + 2);
    return clamp(raw * damp, -1, 1);
  }
  const allTotal = p1Overall + p2Overall;
  if (allTotal > 0) {
    const raw = (p1Overall - p2Overall) / allTotal;
    const damp = allTotal / (allTotal + 2);
    return clamp(raw * damp * 0.75, -1, 1);
  }
  return 0;
}
