/**
 * Backtesting Module - Quantitative Metrics Calculator
 * Calculates Brier score, calibration curve, ROI, Sharpe ratio and yearly breakdowns.
 */

import { CalibrationBin, YearlyMetrics, SurfaceMetrics, PlattScalingSummary, ModelPrediction } from './types';

export class MetricsCalculator {
  /**
   * Computes Brier Score: 1/N * sum((p_i - y_i)^2)
   * A lower score is better (0 is perfect foresight, 0.25 is random chance)
   */
  public static calculateBrierScore(predictions: { predictedProb: number; actuallyWon: boolean }[]): number {
    if (predictions.length === 0) return 0.25;
    const sum = predictions.reduce((acc, curr) => {
      const y = curr.actuallyWon ? 1.0 : 0.0;
      const diff = curr.predictedProb - y;
      return acc + diff * diff;
    }, 0);
    return Math.round((sum / predictions.length) * 10000) / 10000;
  }

  /**
   * Computes calibration curve bins (Reliability Diagram)
   * Compares predicted probability vs observed empirical win rate
   */
  public static calculateCalibrationCurve(
    predictions: { predictedProb: number; actuallyWon: boolean }[],
    numBins: number = 5
  ): CalibrationBin[] {
    const bins: CalibrationBin[] = [
      { binRange: '50% - 60%', minProb: 0.5, maxProb: 0.6, predictedAvg: 0, empiricalWinRate: 0, count: 0, wins: 0 },
      { binRange: '60% - 70%', minProb: 0.6, maxProb: 0.7, predictedAvg: 0, empiricalWinRate: 0, count: 0, wins: 0 },
      { binRange: '70% - 80%', minProb: 0.7, maxProb: 0.8, predictedAvg: 0, empiricalWinRate: 0, count: 0, wins: 0 },
      { binRange: '80% - 90%', minProb: 0.8, maxProb: 0.9, predictedAvg: 0, empiricalWinRate: 0, count: 0, wins: 0 },
      { binRange: '90% - 100%', minProb: 0.9, maxProb: 1.01, predictedAvg: 0, empiricalWinRate: 0, count: 0, wins: 0 },
    ];

    const sumPred = [0, 0, 0, 0, 0];

    for (const p of predictions) {
      // Normalize prob to favorite side (prob >= 0.5)
      const favProb = p.predictedProb >= 0.5 ? p.predictedProb : 1 - p.predictedProb;
      const favWon = p.predictedProb >= 0.5 ? p.actuallyWon : !p.actuallyWon;

      for (let i = 0; i < bins.length; i++) {
        if (favProb >= bins[i].minProb && favProb < bins[i].maxProb) {
          bins[i].count++;
          sumPred[i] += favProb;
          if (favWon) bins[i].wins++;
          break;
        }
      }
    }

    for (let i = 0; i < bins.length; i++) {
      if (bins[i].count > 0) {
        bins[i].predictedAvg = Math.round((sumPred[i] / bins[i].count) * 1000) / 10;
        bins[i].empiricalWinRate = Math.round((bins[i].wins / bins[i].count) * 1000) / 10;
      }
    }

    return bins;
  }

  /**
   * Generates annual breakdown metrics
   */
  public static calculateYearlyBreakdown(predictions: ModelPrediction[]): YearlyMetrics[] {
    const byYear = new Map<number, ModelPrediction[]>();

    for (const pred of predictions) {
      const yr = pred.match.year;
      if (!byYear.has(yr)) byYear.set(yr, []);
      byYear.get(yr)!.push(pred);
    }

    const years = Array.from(byYear.keys()).sort((a, b) => a - b);
    const result: YearlyMetrics[] = [];

    for (const year of years) {
      const yearMatches = byYear.get(year)!;
      const totalMatches = yearMatches.length;

      // Filter bets placed
      const bets = yearMatches.filter((p) => p.hasValue && p.stakeUnits > 0);
      const totalBets = bets.length;
      const winningBets = bets.filter((b) => b.won).length;
      const betWinRate = totalBets > 0 ? Math.round((winningBets / totalBets) * 1000) / 10 : 0;

      const totalStaked = Math.round(bets.reduce((acc, b) => acc + b.stakeUnits, 0) * 100) / 100;
      const totalProfit = Math.round(bets.reduce((acc, b) => acc + b.profitUnits, 0) * 100) / 100;
      const roi = totalStaked > 0 ? Math.round((totalProfit / totalStaked) * 1000) / 10 : 0;

      const brierScore = this.calculateBrierScore(
        yearMatches.map((m) => ({
          predictedProb: m.p1WinProb,
          actuallyWon: m.match.winner === m.match.player1,
        }))
      );

      // Max drawdown in that year
      let peak = 1000;
      let cur = 1000;
      let maxDd = 0;
      for (const b of bets) {
        cur += b.profitUnits;
        if (cur > peak) peak = cur;
        else {
          const dd = (peak - cur) / peak;
          if (dd > maxDd) maxDd = dd;
        }
      }

      result.push({
        year,
        totalMatches,
        totalBets,
        winningBets,
        betWinRate,
        totalStaked,
        totalProfit,
        roi,
        brierScore,
        maxDrawdown: Math.round(maxDd * 1000) / 10,
      });
    }

    return result;
  }

  /**
   * Generates breakdown by surface (Hard / Clay / Grass / Carpet) comparing Model Brier vs Pinnacle/Market Brier.
   */
  public static calculateSurfaceBreakdown(predictions: ModelPrediction[]): SurfaceMetrics[] {
    const bySurface = new Map<string, ModelPrediction[]>();

    for (const pred of predictions) {
      const surf = pred.match.surface || 'Hard';
      if (!bySurface.has(surf)) bySurface.set(surf, []);
      bySurface.get(surf)!.push(pred);
    }

    const surfaces = Array.from(bySurface.keys()).sort();
    const out: SurfaceMetrics[] = [];

    for (const surface of surfaces) {
      const list = bySurface.get(surface)!;
      const bets = list.filter((p) => p.hasValue && p.stakeUnits > 0);
      const winningBets = bets.filter((b) => b.won).length;
      const totalStaked = Math.round(bets.reduce((acc, b) => acc + b.stakeUnits, 0) * 100) / 100;
      const totalProfit = Math.round(bets.reduce((acc, b) => acc + b.profitUnits, 0) * 100) / 100;

      const brierModel = this.calculateBrierScore(
        list.map((m) => ({
          predictedProb: m.p1WinProb,
          actuallyWon: m.match.winner === m.match.player1,
        }))
      );

      const withOdds = list.filter((m) => m.marketOddsP1 > 1 && m.marketOddsP2 > 1);
      const brierBenchmark = this.calculateBrierScore(
        withOdds.map((m) => {
          const r1 = 1 / m.marketOddsP1;
          const r2 = 1 / m.marketOddsP2;
          return {
            predictedProb: r1 / (r1 + r2),
            actuallyWon: m.match.winner === m.match.player1,
          };
        })
      );

      out.push({
        surface,
        totalMatches: list.length,
        totalBets: bets.length,
        winningBets,
        betWinRate: bets.length > 0 ? Math.round((winningBets / bets.length) * 1000) / 10 : 0,
        totalStaked,
        totalProfit,
        roi: totalStaked > 0 ? Math.round((totalProfit / totalStaked) * 1000) / 10 : 0,
        brierModel,
        brierBenchmark,
      });
    }

    return out;
  }

  /**
   * Fits 1D Platt scaling: p' = sigmoid(a * logit(p) + b) with mild L2 shrinkage toward identity (a=1, b=0).
   */
  public static fitPlattScaling(
    samples: { predictedProb: number; actuallyWon: boolean }[],
    epochs: number = 120,
    lr: number = 0.05
  ): { a: number; b: number } {
    if (samples.length < 30) return { a: 1, b: 0 };

    const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
    const xs = samples.map((s) => {
      const p = clampP(s.predictedProb);
      return Math.log(p / (1 - p));
    });
    const ys = samples.map((s) => (s.actuallyWon ? 1 : 0));

    let a = 1.0;
    let b = 0.0;
    const n = samples.length;
    const l2 = 0.01;

    for (let ep = 0; ep < epochs; ep++) {
      let ga = 0;
      let gb = 0;
      for (let i = 0; i < n; i++) {
        const z = a * xs[i] + b;
        const pHat = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
        const err = pHat - ys[i];
        ga += err * xs[i];
        gb += err;
      }
      a -= lr * (ga / n + l2 * (a - 1));
      b -= lr * (gb / n + l2 * b);
      a = Math.max(0.3, Math.min(2.0, a));
      b = Math.max(-1.0, Math.min(1.0, b));
    }

    return {
      a: Math.round(a * 10000) / 10000,
      b: Math.round(b * 10000) / 10000,
    };
  }

  public static applyPlattScaling(prob: number, params: { a: number; b: number }): number {
    const p = Math.min(0.99, Math.max(0.01, prob));
    const x = Math.log(p / (1 - p));
    const z = params.a * x + params.b;
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  }

  /**
   * Evaluates Platt scaling strictly out-of-sample (fits on first chronological half, scores second half).
   */
  public static evaluatePlattScalingOutOfSample(
    predictions: { predictedProb: number; actuallyWon: boolean }[]
  ): PlattScalingSummary {
    if (predictions.length < 100) {
      const brier = this.calculateBrierScore(predictions);
      return {
        a: 1,
        b: 0,
        sampleCount: predictions.length,
        brierBefore: brier,
        brierAfter: brier,
        deltaBrier: 0,
        improved: false,
      };
    }

    const split = Math.floor(predictions.length / 2);
    const fitSet = predictions.slice(0, split);
    const testSet = predictions.slice(split);

    const params = this.fitPlattScaling(fitSet);
    const brierBefore = this.calculateBrierScore(testSet);
    const brierAfter = this.calculateBrierScore(
      testSet.map((s) => ({
        predictedProb: this.applyPlattScaling(s.predictedProb, params),
        actuallyWon: s.actuallyWon,
      }))
    );
    const deltaBrier = Math.round((brierAfter - brierBefore) * 10000) / 10000;

    return {
      a: params.a,
      b: params.b,
      sampleCount: testSet.length,
      brierBefore,
      brierAfter,
      deltaBrier,
      improved: brierAfter < brierBefore,
    };
  }
}
