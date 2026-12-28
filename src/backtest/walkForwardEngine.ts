/**
 * Backtesting Module - Walk-Forward Validation Engine
 * Runs strict walk-forward cross-validation without future lookahead.
 */

import { NormalizedMatch, ModelPrediction, BacktestReport, MatchFeatures } from './types';
import { FeaturePipeline } from './featurePipeline';
import { ModelCalibrator } from './modelCalibrator';
import { BettingEngine, BettingStrategyConfig } from './bettingEngine';
import { MetricsCalculator } from './metricsCalculator';
import { loadHistoricalDataset } from './dataLoader';

export interface WalkForwardOptions {
  startYear: number;
  endYear: number;
  circuit: 'ATP' | 'WTA' | 'both';
  oddsSource: 'pinnacle' | 'bet365' | 'best';
  kellyFraction: number;
  initialBankroll: number;
  minExpectedValue: number;
  maxStakePercent: number;
  minOdds?: number;
  maxOdds?: number;
  onProgress?: (year: number, processed: number, total: number) => void;
}

export class WalkForwardEngine {
  public static async run(options: WalkForwardOptions): Promise<BacktestReport> {
    const {
      startYear,
      endYear,
      circuit,
      oddsSource,
      kellyFraction,
      initialBankroll,
      minExpectedValue,
      maxStakePercent,
      minOdds = 1.25,
      maxOdds = 5.5,
      onProgress,
    } = options;

    // We warm up the model with at least 2-3 years prior to startYear (or start at 2015)
    const warmUpStartYear = Math.max(2015, startYear - 3);

    console.log(`[WalkForward] Loading data from ${warmUpStartYear} to ${endYear}...`);
    const allMatches = await loadHistoricalDataset(warmUpStartYear, endYear, circuit);

    if (allMatches.length === 0) {
      throw new Error(`No match data found for years ${warmUpStartYear}-${endYear}.`);
    }

    console.log(`[WalkForward] Loaded ${allMatches.length} total matches. Starting pipeline...`);

    const pipeline = new FeaturePipeline();
    const calibrator = new ModelCalibrator();
    const bettingEngine = new BettingEngine(initialBankroll, {
      kellyFraction,
      minExpectedValue,
      maxStakePercent,
      minOdds,
      maxOdds,
    });

    const historicalTrainingSamples: { features: MatchFeatures; p1Won: boolean }[] = [];
    const evaluationPredictions: ModelPrediction[] = [];
    const bankrollCurveSample: { matchIndex: number; date: string; bankroll: number }[] = [];

    let currentEvalYear: number | null = null;

    // Process every single match in strict chronological order
    for (let idx = 0; idx < allMatches.length; idx++) {
      const match = allMatches[idx];
      const matchYear = match.year;

      // Extract features strictly BEFORE the match takes place
      const features = pipeline.extractFeatures(match);
      const p1ActuallyWon = match.winner === match.player1;

      // Check if we are in warm-up or evaluation period
      const isEvaluationMatch = matchYear >= startYear && matchYear <= endYear;

      // If moving into a new test year, train/recalibrate model weights on all prior data
      if (isEvaluationMatch && matchYear !== currentEvalYear) {
        currentEvalYear = matchYear;
        console.log(`[WalkForward] === Commencing Test Year ${currentEvalYear} ===`);
        console.log(`[WalkForward] Calibrating model on ${historicalTrainingSamples.length} previous matches...`);
        calibrator.trainOnDataset(historicalTrainingSamples, 3, 0.02);
      }

      if (isEvaluationMatch) {
        // Model predicts without seeing the winner
        const p1Prob = calibrator.predictProbability(features);
        const p2Prob = Math.round((1.0 - p1Prob) * 1000) / 1000;

        // Extract odds based on user preference
        let odds1 = 0;
        let odds2 = 0;

        if (oddsSource === 'pinnacle') {
          odds1 = match.odds.pinnacle?.p1 || match.odds.bet365?.p1 || 0;
          odds2 = match.odds.pinnacle?.p2 || match.odds.bet365?.p2 || 0;
        } else if (oddsSource === 'bet365') {
          odds1 = match.odds.bet365?.p1 || match.odds.pinnacle?.p1 || 0;
          odds2 = match.odds.bet365?.p2 || match.odds.pinnacle?.p2 || 0;
        } else {
          // Best available market odds
          odds1 = match.odds.best?.p1 || match.odds.pinnacle?.p1 || match.odds.bet365?.p1 || 0;
          odds2 = match.odds.best?.p2 || match.odds.pinnacle?.p2 || match.odds.bet365?.p2 || 0;
        }

        const vigInfo = odds1 > 1 && odds2 > 1 ? bettingEngine.removeVig(odds1, odds2) : { fairOdds1: 0, fairOdds2: 0, margin: 0 };

        // Evaluate bet if valid odds exist
        let betResult = {
          hasValue: false,
          valueSide: null as 'P1' | 'P2' | null,
          chosenOdds: 0,
          chosenProb: 0,
          stakeUnits: 0,
          profitUnits: 0,
          ev: 0,
          bankrollBefore: bettingEngine.getBankroll(),
          bankrollAfter: bettingEngine.getBankroll(),
          won: false,
        };

        if (odds1 > 1.05 && odds2 > 1.05) {
          betResult = bettingEngine.evaluateBet(
            p1Prob,
            p2Prob,
            odds1,
            odds2,
            p1ActuallyWon,
            match.isRetired
          );
        }

        const predictionRecord: ModelPrediction = {
          match,
          features,
          p1WinProb: p1Prob,
          p2WinProb: p2Prob,
          predictedWinner: p1Prob >= 0.5 ? match.player1 : match.player2,
          confidence: Math.round(Math.max(p1Prob, p2Prob) * 1000) / 10,
          marketOddsP1: odds1,
          marketOddsP2: odds2,
          fairOddsP1: vigInfo.fairOdds1,
          fairOddsP2: vigInfo.fairOdds2,
          evP1: odds1 > 1 ? Math.round((p1Prob * odds1 - 1) * 1000) / 10 : 0,
          evP2: odds2 > 1 ? Math.round((p2Prob * odds2 - 1) * 1000) / 10 : 0,
          hasValue: betResult.hasValue,
          valueSide: betResult.valueSide,
          chosenOdds: betResult.chosenOdds,
          chosenProb: betResult.chosenProb,
          chosenPlayer: betResult.valueSide === 'P1' ? match.player1 : match.player2,
          won: betResult.won,
          kellyStakeFraction: bettingEngine.calculateKellyFraction(betResult.chosenProb, betResult.chosenOdds),
          stakeUnits: betResult.stakeUnits,
          profitUnits: betResult.profitUnits,
          bankrollBefore: betResult.bankrollBefore,
          bankrollAfter: betResult.bankrollAfter,
        };

        evaluationPredictions.push(predictionRecord);

        // Record bankroll curve point every 25 matches or on bets
        if (betResult.hasValue || evaluationPredictions.length % 50 === 0) {
          bankrollCurveSample.push({
            matchIndex: evaluationPredictions.length,
            date: match.dateStr,
            bankroll: bettingEngine.getBankroll(),
          });
        }
      }

      // Add to training corpus for subsequent years
      historicalTrainingSamples.push({ features, p1Won: p1ActuallyWon });

      // STEP 2: Update feature pipeline state ONLY AFTER match has been evaluated
      pipeline.updateStateAfterMatch(match);

      if (onProgress && idx % 200 === 0) {
        onProgress(matchYear, idx + 1, allMatches.length);
      }
    }

    console.log(`[WalkForward] Finished evaluating ${evaluationPredictions.length} matches.`);

    // Compute final metrics
    const allBets = evaluationPredictions.filter((p) => p.hasValue && p.stakeUnits > 0);
    const winningBets = allBets.filter((b) => b.won);
    const totalStaked = Math.round(allBets.reduce((sum, b) => sum + b.stakeUnits, 0) * 100) / 100;
    const totalProfit = Math.round(allBets.reduce((sum, b) => sum + b.profitUnits, 0) * 100) / 100;
    const overallRoi = totalStaked > 0 ? Math.round((totalProfit / totalStaked) * 1000) / 10 : 0;

    // Accuracy on favorite predictions
    const favPredictions = evaluationPredictions.filter((p) => p.confidence >= 50);
    const correctFavs = favPredictions.filter((p) => {
      const predWinner = p.p1WinProb >= 0.5 ? p.match.player1 : p.match.player2;
      return predWinner === p.match.winner;
    });

    const brierModel = MetricsCalculator.calculateBrierScore(
      evaluationPredictions.map((p) => ({
        predictedProb: p.p1WinProb,
        actuallyWon: p.match.winner === p.match.player1,
      }))
    );

    // Benchmark Brier score using market implied odds
    const matchesWithOdds = evaluationPredictions.filter((p) => p.marketOddsP1 > 1 && p.marketOddsP2 > 1);
    const brierOdds = MetricsCalculator.calculateBrierScore(
      matchesWithOdds.map((p) => {
        const rawP1 = 1 / p.marketOddsP1;
        const rawP2 = 1 / p.marketOddsP2;
        const normP1 = rawP1 / (rawP1 + rawP2);
        return {
          predictedProb: normP1,
          actuallyWon: p.match.winner === p.match.player1,
        };
      })
    );

    const calibrationCurve = MetricsCalculator.calculateCalibrationCurve(
      evaluationPredictions.map((p) => ({
        predictedProb: p.p1WinProb,
        actuallyWon: p.match.winner === p.match.player1,
      }))
    );

    const yearlyBreakdown = MetricsCalculator.calculateYearlyBreakdown(evaluationPredictions);
    const surfaceBreakdown = MetricsCalculator.calculateSurfaceBreakdown(evaluationPredictions);
    const plattScaling = MetricsCalculator.evaluatePlattScalingOutOfSample(
      evaluationPredictions.map((p) => ({
        predictedProb: p.p1WinProb,
        actuallyWon: p.match.winner === p.match.player1,
      }))
    );

    const report: BacktestReport = {
      timestamp: new Date().toISOString(),
      parameters: {
        startYear,
        endYear,
        circuit,
        oddsSource,
        kellyFraction,
        initialBankroll,
        minExpectedValue,
        maxStakePercent,
      },
      overall: {
        totalEvaluatedMatches: evaluationPredictions.length,
        totalBetsPlaced: allBets.length,
        bettingFrequencyPercent:
          evaluationPredictions.length > 0 ? Math.round((allBets.length / evaluationPredictions.length) * 1000) / 10 : 0,
        accuracyOnBets: allBets.length > 0 ? Math.round((winningBets.length / allBets.length) * 1000) / 10 : 0,
        accuracyOverallFavorites:
          favPredictions.length > 0 ? Math.round((correctFavs.length / favPredictions.length) * 1000) / 10 : 0,
        brierScoreModel: brierModel,
        brierScoreBenchmarkOdds: brierOdds,
        initialBankroll,
        finalBankroll: bettingEngine.getBankroll(),
        totalStaked,
        netProfit: totalProfit,
        overallRoi,
        maxDrawdownPercent: bettingEngine.getMaxDrawdown(),
        sharpeRatioEstimate: Math.round((overallRoi / (bettingEngine.getMaxDrawdown() || 10)) * 100) / 100,
      },
      yearlyBreakdown,
      surfaceBreakdown,
      plattScaling,
      calibrationCurve,
      bankrollCurveSample,
    };

    return report;
  }
}
