/**
 * Backtesting Module - Quantitative Metrics Calculator
 * Calculates Brier score, calibration curve, ROI, Sharpe ratio and yearly breakdowns.
 */

import { CalibrationBin, YearlyMetrics, ModelPrediction } from './types';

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
}
