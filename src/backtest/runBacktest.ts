/**
 * Backtesting Module - CLI Runner
 * Executes walk-forward validation and outputs professional quantitative analytics report.
 */

import * as fs from 'fs';
import * as path from 'path';
import { WalkForwardEngine, WalkForwardOptions } from './walkForwardEngine';

function parseArgs(): WalkForwardOptions {
  const args = process.argv.slice(2);
  const options: WalkForwardOptions = {
    startYear: 2021,
    endYear: 2024,
    circuit: 'ATP',
    oddsSource: 'pinnacle',
    kellyFraction: 0.25,
    initialBankroll: 1000,
    minExpectedValue: 0.03,
    maxStakePercent: 0.03,
  };

  for (const arg of args) {
    if (arg.startsWith('--start=')) options.startYear = parseInt(arg.split('=')[1], 10);
    if (arg.startsWith('--end=')) options.endYear = parseInt(arg.split('=')[1], 10);
    if (arg.startsWith('--circuit=')) options.circuit = arg.split('=')[1] as any;
    if (arg.startsWith('--odds=')) options.oddsSource = arg.split('=')[1] as any;
    if (arg.startsWith('--kelly=')) options.kellyFraction = parseFloat(arg.split('=')[1]);
    if (arg.startsWith('--bankroll=')) options.initialBankroll = parseFloat(arg.split('=')[1]);
    if (arg.startsWith('--min-ev=')) options.minExpectedValue = parseFloat(arg.split('=')[1]);
    if (arg.startsWith('--max-stake=')) options.maxStakePercent = parseFloat(arg.split('=')[1]);
    if (arg.startsWith('--min-odds=')) options.minOdds = parseFloat(arg.split('=')[1]);
    if (arg.startsWith('--max-odds=')) options.maxOdds = parseFloat(arg.split('=')[1]);
  }

  return options;
}

function printAsciiDashboard(report: any): void {
  const { parameters, overall, yearlyBreakdown, calibrationCurve } = report;

  console.log('\n' + '='.repeat(84));
  console.log('   🎾 ACEPREDICT PRO - REPORTE CUANTITATIVO DE BACKTESTING WALK-FORWARD 🎾');
  console.log('   Fuente de Datos: tennis-data.co.uk | Sin Fuga de Información | Criterio 1/4 Kelly');
  console.log('='.repeat(84));

  console.log('\n📋 CONFIGURACIÓN DEL SISTEMA:');
  console.log(`   • Ventana de Test:      ${parameters.startYear} - ${parameters.endYear} (Walk-Forward expansivo)`);
  console.log(`   • Circuito:             ${parameters.circuit.toUpperCase()}`);
  console.log(`   • Casa de Cuotas:       ${parameters.oddsSource.toUpperCase()} (Pinnacle Sports / Bet365)`);
  console.log(`   • Rango de Cuotas:      ${parameters.minOdds ?? 1.25} - ${parameters.maxOdds ?? 5.5}`);
  console.log(`   • Gestión de Banca:     ${parameters.kellyFraction * 100}% Kelly (Fraccional 1/4)`);
  console.log(`   • Banca Inicial:        ${parameters.initialBankroll.toFixed(2)} unidades`);
  console.log(`   • Umbral Mínimo EV+:    +${(parameters.minExpectedValue * 100).toFixed(1)}%`);
  console.log(`   • Máximo Stake/Apuesta: ${(parameters.maxStakePercent * 100).toFixed(1)}% del bank`);

  console.log('\n📊 RESULTADOS GLOBALES:');
  console.log(`   • Total Partidos Evaluados:     ${overall.totalEvaluatedMatches.toLocaleString()}`);
  console.log(`   • Apuestas con Valor (EV+):     ${overall.totalBetsPlaced.toLocaleString()} (${overall.bettingFrequencyPercent}% del total)`);
  console.log(`   • Tasa de Acierto en Apuestas:  ${overall.accuracyOnBets}%`);
  console.log(`   • Acierto Favorito Global:      ${overall.accuracyOverallFavorites}%`);
  console.log(`   • Brier Score Modelo:           ${overall.brierScoreModel.toFixed(4)} (Benchmark Casa: ${overall.brierScoreBenchmarkOdds.toFixed(4)})`);
  console.log(`   • Total Invertido (Staked):     ${overall.totalStaked.toFixed(2)} u`);
  console.log(`   • Beneficio Neto (Profit):      ${overall.netProfit >= 0 ? '+' : ''}${overall.netProfit.toFixed(2)} u`);
  console.log(`   • ROI Global Acumulado:         ${overall.overallRoi >= 0 ? '+' : ''}${overall.overallRoi}%`);
  console.log(`   • Banca Final:                  ${overall.finalBankroll.toFixed(2)} u (${overall.finalBankroll >= parameters.initialBankroll ? '+' : ''}${(((overall.finalBankroll - parameters.initialBankroll) / parameters.initialBankroll) * 100).toFixed(1)}%)`);
  console.log(`   • Drawdown Máximo:              -${overall.maxDrawdownPercent}%`);

  console.log('\n📅 DESGLOSE ANUAL (WALK-FORWARD FUERA DE MUESTRA):');
  console.log('-'.repeat(84));
  console.log(
    'Año  | Partidos | Apuestas | Acierto % |  Invertido  | Beneficio  |   ROI %   | Brier'
  );
  console.log('-'.repeat(84));
  for (const y of yearlyBreakdown) {
    const yrStr = String(y.year).padEnd(4);
    const mStr = String(y.totalMatches).padStart(8);
    const bStr = String(y.totalBets).padStart(8);
    const accStr = `${y.betWinRate}%`.padStart(9);
    const stkStr = `${y.totalStaked.toFixed(1)} u`.padStart(11);
    const pftStr = `${y.totalProfit >= 0 ? '+' : ''}${y.totalProfit.toFixed(1)} u`.padStart(10);
    const roiStr = `${y.roi >= 0 ? '+' : ''}${y.roi}%`.padStart(9);
    const brierStr = y.brierScore.toFixed(4).padStart(7);
    console.log(`${yrStr} | ${mStr} | ${bStr} | ${accStr} | ${stkStr} | ${pftStr} | ${roiStr} | ${brierStr}`);
  }
  console.log('-'.repeat(84));

  console.log('\n🎯 DIAGRAMA DE FIABILIDAD Y CALIBRACIÓN DE PROBABILIDADES:');
  console.log('-'.repeat(84));
  console.log('Rango de Probabilidad | Partidos | Pred. Promedio | Acierto Real % | Desviación');
  console.log('-'.repeat(84));
  for (const c of calibrationCurve) {
    if (c.count === 0) continue;
    const rng = c.binRange.padEnd(21);
    const cnt = String(c.count).padStart(8);
    const pred = `${c.predictedAvg}%`.padStart(14);
    const obs = `${c.empiricalWinRate}%`.padStart(14);
    const diff = Math.round((c.empiricalWinRate - c.predictedAvg) * 10) / 10;
    const diffStr = `${diff >= 0 ? '+' : ''}${diff}%`.padStart(10);
    console.log(`${rng} | ${cnt} | ${pred} | ${obs} | ${diffStr}`);
  }
  console.log('-'.repeat(84));

  if (Array.isArray(report.surfaceBreakdown) && report.surfaceBreakdown.length > 0) {
    console.log('\n🏟️ DESGLOSE POR SUPERFICIE (MODELO VS BENCHMARK PINNACLE):');
    console.log('-'.repeat(84));
    console.log('Superficie | Partidos | Apuestas | Acierto % |   ROI %   | Brier Mod | Brier Pin');
    console.log('-'.repeat(84));
    for (const s of report.surfaceBreakdown) {
      const sName = String(s.surface).padEnd(10);
      const mStr = String(s.totalMatches).padStart(8);
      const bStr = String(s.totalBets).padStart(8);
      const accStr = `${s.betWinRate}%`.padStart(9);
      const roiStr = `${s.roi >= 0 ? '+' : ''}${s.roi}%`.padStart(9);
      const bmStr = s.brierModel.toFixed(4).padStart(9);
      const bpStr = s.brierBenchmark.toFixed(4).padStart(9);
      console.log(`${sName} | ${mStr} | ${bStr} | ${accStr} | ${roiStr} | ${bmStr} | ${bpStr}`);
    }
    console.log('-'.repeat(84));
  }

  if (report.plattScaling) {
    const p = report.plattScaling;
    console.log('\n📐 EXPERIMENTO PLATT SCALING (FUERA DE MUESTRA, SIN TOCAR PESOS):');
    console.log(
      `   • Parámetros (a=${p.a}, b=${p.b}) sobre ${p.sampleCount} partidos de test: ` +
      `Brier ${p.brierBefore.toFixed(4)} → ${p.brierAfter.toFixed(4)} ` +
      `(${p.deltaBrier >= 0 ? '+' : ''}${p.deltaBrier.toFixed(4)} · ${p.improved ? 'mejoró' : 'no mejoró'})`
    );
  }
}

async function main() {
  const options = parseArgs();

  console.log('[Backtest Runner] Inicializando simulación cuantitativa...');
  console.log(`Configuración: Start=${options.startYear}, End=${options.endYear}, Circuit=${options.circuit}, Odds=${options.oddsSource}`);

  const startTime = Date.now();
  try {
    const report = await WalkForwardEngine.run({
      ...options,
      onProgress: (year, processed, total) => {
        process.stdout.write(`\r[Progreso] Procesando año ${year}... (${processed}/${total} partidos)`);
      },
    });

    console.log('\n[Backtest Runner] Simulación completada en ' + ((Date.now() - startTime) / 1000).toFixed(1) + 's');
    printAsciiDashboard(report);

    // Ensure output directory exists
    const outDir = path.resolve(process.cwd(), 'src', 'backtest', 'output');
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }

    const reportPath = path.join(outDir, 'backtest_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(`\n💾 Reporte completo exportado con éxito a:\n   ${reportPath}`);
    console.log('='.repeat(84) + '\n');
  } catch (err: any) {
    console.error('\n❌ Error durante la ejecución del backtesting:', err.message);
    process.exit(1);
  }
}

main();
