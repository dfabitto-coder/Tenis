/**
 * Backtesting Module - Statistical Model Calibrator
 * Pure mathematical Multivariate Logistic Regression with SGD on Log-Loss. No AI/LLM.
 */

import { MatchFeatures } from './types';

export interface ModelCoefficients {
  surfaceElo: number;
  overallElo: number;
  h2h: number;
  recentForm: number;
  surfaceWinRate: number;
  rank: number;
  restDays: number;
  bias: number;
  scalingK: number;
}

export const DEFAULT_COEFFICIENTS: ModelCoefficients = {
  surfaceElo: 0.36,
  overallElo: 0.24,
  h2h: 0.12,
  recentForm: 0.10,
  surfaceWinRate: 0.08,
  rank: 0.06,
  restDays: 0.04,
  bias: 0.0,
  scalingK: 2.2,
};

export class ModelCalibrator {
  private coeffs: ModelCoefficients;

  constructor(initialCoeffs?: Partial<ModelCoefficients>) {
    this.coeffs = { ...DEFAULT_COEFFICIENTS, ...(initialCoeffs || {}) };
  }

  public getCoefficients(): ModelCoefficients {
    return { ...this.coeffs };
  }

  /**
   * Predict win probability for Player 1 (between 0.01 and 0.99)
   */
  public predictProbability(features: MatchFeatures): number {
    const c = this.coeffs;

    const z =
      c.surfaceElo * features.surfaceEloAdv +
      c.overallElo * features.overallEloAdv +
      c.h2h * features.h2hAdv +
      c.recentForm * features.recentFormAdv +
      c.surfaceWinRate * features.surfaceWinRateAdv +
      c.rank * features.rankAdv +
      c.restDays * features.restDaysAdv +
      c.bias;

    // Logistic sigmoid
    const prob = 1 / (1 + Math.exp(-c.scalingK * z));
    return Math.max(0.02, Math.min(0.98, prob));
  }

  /**
   * Trains/refines model weights on historical match dataset using Log-Loss SGD
   */
  public trainOnDataset(
    trainingSamples: { features: MatchFeatures; p1Won: boolean }[],
    epochs: number = 3,
    learningRate: number = 0.02
  ): void {
    if (trainingSamples.length === 0) return;

    for (let ep = 0; ep < epochs; ep++) {
      // Shuffle samples
      const shuffled = [...trainingSamples].sort(() => Math.random() - 0.5);

      for (const sample of shuffled) {
        const { features, p1Won } = sample;
        const y = p1Won ? 1.0 : 0.0;
        const p = this.predictProbability(features);

        // Derivative of log loss w.r.t z is (p - y)
        const error = p - y;

        // Gradient descent step: w_i = w_i - lr * error * x_i
        const lr = learningRate / (1 + ep * 0.2);

        this.coeffs.surfaceElo = Math.max(0.05, this.coeffs.surfaceElo - lr * error * features.surfaceEloAdv);
        this.coeffs.overallElo = Math.max(0.05, this.coeffs.overallElo - lr * error * features.overallEloAdv);
        this.coeffs.h2h = Math.max(0.02, this.coeffs.h2h - lr * error * features.h2hAdv);
        this.coeffs.recentForm = Math.max(0.02, this.coeffs.recentForm - lr * error * features.recentFormAdv);
        this.coeffs.surfaceWinRate = Math.max(0.02, this.coeffs.surfaceWinRate - lr * error * features.surfaceWinRateAdv);
        this.coeffs.rank = Math.max(0.02, this.coeffs.rank - lr * error * features.rankAdv);
        this.coeffs.restDays = Math.max(0.01, this.coeffs.restDays - lr * error * features.restDaysAdv);
        this.coeffs.bias = this.coeffs.bias - lr * error * 0.1;
      }

      // Re-normalize weights so sum of feature coefficients is ~1.0
      const sum =
        this.coeffs.surfaceElo +
        this.coeffs.overallElo +
        this.coeffs.h2h +
        this.coeffs.recentForm +
        this.coeffs.surfaceWinRate +
        this.coeffs.rank +
        this.coeffs.restDays;

      if (sum > 0) {
        this.coeffs.surfaceElo = (this.coeffs.surfaceElo / sum) * 1.0;
        this.coeffs.overallElo = (this.coeffs.overallElo / sum) * 1.0;
        this.coeffs.h2h = (this.coeffs.h2h / sum) * 1.0;
        this.coeffs.recentForm = (this.coeffs.recentForm / sum) * 1.0;
        this.coeffs.surfaceWinRate = (this.coeffs.surfaceWinRate / sum) * 1.0;
        this.coeffs.rank = (this.coeffs.rank / sum) * 1.0;
        this.coeffs.restDays = (this.coeffs.restDays / sum) * 1.0;
      }
    }
  }
}
