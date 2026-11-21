/**
 * Comparativa de Estrategias de Aprendizaje
 * Ejecuta 3 escenarios en paralelo sobre los mismos datos históricos
 * para determinar cuál ofrece mejor Brier Score y ROI.
 */

import { loadHistoricalDataset } from './dataLoader';
import { FeaturePipeline } from './featurePipeline';
import { ModelCalibrator } from './modelCalibrator';
import { BettingEngine } from './bettingEngine';
import { MetricsCalculator } from './metricsCalculator';
import { MatchFeatures } from './types';

interface StrategyResult {
  name: string;
  brierScore: number;
  accuracy: number;
  totalBets: number;
  roi: number;
  finalBankroll: number;
}

export async function runComparison() {
  const startYear = 2021;
  const endYear = 2023; // Ajusta según tus datos
  const circuit = 'ATP';
  const warmUpStartYear = 2015;

  console.log(`\n🎾 Cargando datos de ${warmUpStartYear} a ${endYear}...`);
  const allMatches = await loadHistoricalDataset(warmUpStartYear, endYear, circuit);
  console.log(`✅ ${allMatches.length} partidos cargados. Iniciando simulación paralela...\n`);

  // --- INICIALIZACIÓN DE LOS 3 ESCENARIOS ---
  
  // Escenario A: Estático (Entrena una vez al inicio y NUNCA más)
  const calibratorStatic = new ModelCalibrator();
  const bettingStatic = new BettingEngine(1000, { kellyFraction: 0.25, minExpectedValue: 0.03, maxStakePercent: 0.03 });
  const predictionsStatic: any[] = [];

  // Escenario B: App en Vivo (Actualiza cada 5 partidos con mini-batch)
  const calibratorLive = new ModelCalibrator();
  const bettingLive = new BettingEngine(1000, { kellyFraction: 0.25, minExpectedValue: 0.03, maxStakePercent: 0.03 });
  const predictionsLive: any[] = [];
  let liveBuffer: { features: MatchFeatures; p1Won: boolean }[] = [];

  // Escenario C: Walk-Forward Anual (Tu backtest actual, entrena una vez por año)
  const calibratorWF = new ModelCalibrator();
  const bettingWF = new BettingEngine(1000, { kellyFraction: 0.25, minExpectedValue: 0.03, maxStakePercent: 0.03 });
  const predictionsWF: any[] = [];
  let currentEvalYear: number | null = null;
  const historicalSamples: { features: MatchFeatures; p1Won: boolean }[] = [];

  const pipeline = new FeaturePipeline();

  // --- BUCLE PRINCIPAL CRONOLÓGICO ---
  for (const match of allMatches) {
    const features = pipeline.extractFeatures(match);
    const p1ActuallyWon = match.winner === match.player1;
    const isEvaluationMatch = match.year >= startYear && match.year <= endYear;

    if (isEvaluationMatch) {
      // 1. ESCENARIO A: ESTÁTICO
      const probStatic = calibratorStatic.predictProbability(features);
      processBet(predictionsStatic, bettingStatic, match, features, probStatic, p1ActuallyWon);

      // 2. ESCENARIO B: LIVE (Mini-batch cada 5)
      const probLive = calibratorLive.predictProbability(features);
      processBet(predictionsLive, bettingLive, match, features, probLive, p1ActuallyWon);
      
      liveBuffer.push({ features, p1Won: p1ActuallyWon });
      if (liveBuffer.length >= 5) {
        // Entrenamos con solo estos 5 partidos. Epochs=1, LR un poco más alto para que haya efecto
        calibratorLive.trainOnDataset(liveBuffer, 1, 0.05);
        liveBuffer = []; // Vaciar buffer
      }

      // 3. ESCENARIO C: WALK-FORWARD ANUAL
      if (match.year !== currentEvalYear) {
        currentEvalYear = match.year;
        calibratorWF.trainOnDataset(historicalSamples, 3, 0.02);
      }
      const probWF = calibratorWF.predictProbability(features);
      processBet(predictionsWF, bettingWF, match, features, probWF, p1ActuallyWon);
    }

    // Todos los escenarios aprenden del pasado para el futuro (acumulación histórica)
    historicalSamples.push({ features, p1Won: p1ActuallyWon });
    pipeline.updateStateAfterMatch(match);
  }

  // --- CÁLCULO DE MÉTRICAS FINALES ---
  const results: StrategyResult[] = [
    evaluateStrategy('A) Estático (Sin aprendizaje en vivo)', predictionsStatic, bettingStatic),
    evaluateStrategy('B) App en Vivo (Aprendizaje cada 5 partidos)', predictionsLive, bettingLive),
    evaluateStrategy('C) Walk-Forward Anual (Recomendado)', predictionsWF, bettingWF),
  ];

  printComparisonDashboard(results);
}

// Helper para procesar apuestas de forma idéntica en los 3 escenarios
function processBet(predictionsArray: any[], bettingEngine: BettingEngine, match: any, features: any, p1Prob: number, p1ActuallyWon: boolean) {
  const p2Prob = 1 - p1Prob;
  const odds1 = match.odds.pinnacle?.p1 || match.odds.bet365?.p1 || 1.5;
  const odds2 = match.odds.pinnacle?.p2 || match.odds.bet365?.p2 || 2.5;

  const betResult = bettingEngine.evaluateBet(p1Prob, p2Prob, odds1, odds2, p1ActuallyWon, match.isRetired || false);

  predictionsArray.push({
    p1WinProb: p1Prob,
    actuallyWon: p1ActuallyWon,
    hasValue: betResult.hasValue,
    won: betResult.won,
    stakeUnits: betResult.stakeUnits,
    profitUnits: betResult.profitUnits,
  });
}

function evaluateStrategy(name: string, predictions: any[], bettingEngine: BettingEngine): StrategyResult {
  const bets = predictions.filter((p: any) => p.hasValue && p.stakeUnits > 0);
  const wins = bets.filter((p: any) => p.won);
  const totalStaked = bets.reduce((sum: number, p: any) => sum + p.stakeUnits, 0);
  const totalProfit = bets.reduce((sum: number, p: any) => sum + p.profitUnits, 0);
  
  const brier = MetricsCalculator.calculateBrierScore(
    predictions.map((p: any) => ({ predictedProb: p.p1WinProb, actuallyWon: p.actuallyWon }))
  );

  return {
    name,
    brierScore: brier,
    accuracy: bets.length > 0 ? (wins.length / bets.length) * 100 : 0,
    totalBets: bets.length,
    roi: totalStaked > 0 ? (totalProfit / totalStaked) * 100 : 0,
    finalBankroll: bettingEngine.getBankroll(),
  };
}

function printComparisonDashboard(results: StrategyResult[]) {
  console.log('\n' + '='.repeat(90));
  console.log('   📊 COMPARATIVA DE ESTRATEGIAS DE APRENDIZAJE (WALK-FORWARD) 📊');
  console.log('='.repeat(90));
  console.log('Estrategia                          | Brier Score ↓ | Acierto % ↑ | Apuestas | ROI % ↑  | Banca Final');
  console.log('-'.repeat(90));
  
  for (const r of results) {
    const nameStr = r.name.padEnd(35);
    const brierStr = r.brierScore.toFixed(4).padStart(13);
    const accStr = r.accuracy.toFixed(1).padStart(9);
    const betsStr = String(r.totalBets).padStart(8);
    const roiStr = (r.roi >= 0 ? '+' : '') + r.roi.toFixed(1) + '%';
    const roiPadded = roiStr.padStart(8);
    const bankStr = r.finalBankroll.toFixed(0).padStart(11);
    
    // Resaltar en verde (console) si es el mejor Brier o ROI (simplificado aquí con texto)
    console.log(`${nameStr} | ${brierStr} | ${accStr}% | ${betsStr} | ${roiPadded} | ${bankStr} u`);
  }
  console.log('='.repeat(90));
  console.log('💡 CONCLUSIÓN: El mejor modelo es el que tiene el Brier Score más bajo');
  console.log('   y un ROI positivo consistente sin sobreajustar (demasiadas apuestas).\n');
}

// Ejecutar si se llama directamente
if (require.main === module) {
  runComparison().catch(console.error);
}