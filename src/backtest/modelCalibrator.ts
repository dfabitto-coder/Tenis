/**
 * Backtesting Module - Unified Statistical Model Calibrator
 * Uses the EXACT same predictCoreProbability() engine as the live application.
 * Fits L2-regularized logistic regression deterministically (batch GD) strictly on prior years.
 */

import { MatchFeatures } from './types';
import {
  CoreFeatureVector,
  CoreModelCoefficients,
  DEFAULT_CORE_COEFFICIENTS,
  predictCoreProbability,
} from '../utils/corePredictionModel.js';

export interface ModelCoefficients extends CoreModelCoefficients {}

export const DEFAULT_COEFFICIENTS: ModelCoefficients = { ...DEFAULT_CORE_COEFFICIENTS };

function toCoreVector(features: MatchFeatures): CoreFeatureVector {
  return {
    surfaceEloAdv: features.surfaceEloAdv,
    overallEloAdv: features.overallEloAdv,
    rankingAdv: features.rankAdv,
    surfaceWinRateAdv: features.surfaceWinRateAdv,
    recentFormAdv: features.recentFormAdv,
    h2hAdv: features.h2hAdv,
    fatigueRestAdv: features.restDaysAdv,
  };
}

export class ModelCalibrator {
  private coeffs: CoreModelCoefficients;

  constructor(initialCoeffs?: Partial<ModelCoefficients>) {
    this.coeffs = { ...DEFAULT_COEFFICIENTS, ...(initialCoeffs || {}) };
  }

  public getCoefficients(): ModelCoefficients {
    return { ...this.coeffs };
  }

  /**
   * Predict win probability for Player 1 using the exact same core logistic model as live production.
   */
  public predictProbability(features: MatchFeatures): number {
    const { p1Prob } = predictCoreProbability(toCoreVector(features), this.coeffs);
    return p1Prob;
  }

  /**
   * Deterministic L2-regularized Batch Gradient Descent on Binary Cross-Entropy (Log-Loss).
   * Strictly fits on historical training samples without lookahead or randomness.
   */
  public trainOnDataset(
    trainingSamples: { features: MatchFeatures; p1Won: boolean }[],
    epochs: number = 300,
    learningRate: number = 0.8,
    l2Lambda: number = 0.005
  ): void {
    const n = trainingSamples.length;
    if (n === 0) return;

    // Fit strictly from zero prior on past years so collinear features (Elo + rank) converge cleanly
    const w: CoreModelCoefficients = {
      surfaceElo: 0,
      overallElo: 0,
      ranking: 0,
      surfaceWinRate: 0,
      recentForm: 0,
      h2h: 0,
      fatigueRest: 0,
      bias: 0,
    };
    const effectiveEpochs = Math.max(250, epochs);
    const baseLr = learningRate < 0.2 ? 0.8 : learningRate;

    for (let ep = 0; ep < effectiveEpochs; ep++) {
      let gSurfElo = 0;
      let gOverElo = 0;
      let gRank = 0;
      let gSurfWr = 0;
      let gForm = 0;
      let gH2H = 0;
      let gRest = 0;
      let gBias = 0;

      for (let i = 0; i < n; i++) {
        const sample = trainingSamples[i];
        const vec = toCoreVector(sample.features);
        const y = sample.p1Won ? 1.0 : 0.0;
        const { p1Prob: p } = predictCoreProbability(vec, w);
        const err = p - y;

        gSurfElo += err * vec.surfaceEloAdv;
        gOverElo += err * vec.overallEloAdv;
        gRank += err * vec.rankingAdv;
        gSurfWr += err * vec.surfaceWinRateAdv;
        gForm += err * vec.recentFormAdv;
        gH2H += err * vec.h2hAdv;
        gRest += err * vec.fatigueRestAdv;
        gBias += err;
      }

      const lr = baseLr / (1 + ep * 0.005);

      w.surfaceElo = Math.max(0, w.surfaceElo - lr * (gSurfElo / n + l2Lambda * w.surfaceElo));
      w.overallElo = Math.max(0, w.overallElo - lr * (gOverElo / n + l2Lambda * w.overallElo));
      w.ranking = Math.max(0, w.ranking - lr * (gRank / n + l2Lambda * w.ranking));
      w.surfaceWinRate = Math.max(0, w.surfaceWinRate - lr * (gSurfWr / n + l2Lambda * w.surfaceWinRate));
      w.recentForm = Math.max(0, w.recentForm - lr * (gForm / n + l2Lambda * w.recentForm));
      w.h2h = Math.max(0, w.h2h - lr * (gH2H / n + l2Lambda * w.h2h));
      w.fatigueRest = Math.max(0, w.fatigueRest - lr * (gRest / n + l2Lambda * w.fatigueRest));
      w.bias = Math.max(-0.15, Math.min(0.15, w.bias - lr * (gBias / n) * 0.2));
    }

    this.coeffs = w;
  }
}
