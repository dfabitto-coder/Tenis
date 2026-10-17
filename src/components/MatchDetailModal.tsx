import React, { useState } from 'react';
import { TennisMatch, ModelWeights } from '../types/tennis';
import {
  X,
  Sparkles,
  Trophy,
  Layers,
  BarChart2,
  RefreshCw,
  Award,
  Zap,
  Target,
  Shield,
  Activity,
  CheckCircle2,
} from 'lucide-react';

interface MatchDetailModalProps {
  match: TennisMatch | null;
  onClose: () => void;
  weights: ModelWeights;
  accuracyRate: number;
  totalFeedbackCount: number;
}

export const MatchDetailModal: React.FC<MatchDetailModalProps> = ({
  match,
  onClose,
  weights,
  accuracyRate,
  totalFeedbackCount,
}) => {
  const [activeTab, setActiveTab] = useState<'ai' | 'h2h' | 'stats'>('ai');
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [isLoadingAi, setIsLoadingAi] = useState(false);

  if (!match) return null;

  const { player1, player2, aiPrediction, h2h } = match;
  const isP1Predicted = aiPrediction.predictedWinnerId === player1.id;
  const predicted = isP1Predicted ? player1 : player2;
  const rival = isP1Predicted ? player2 : player1;

  // Request deep analysis from backend Gemini endpoint
  const handleFetchAiReport = async () => {
    setIsLoadingAi(true);
    try {
      const res = await fetch('/api/tennis/ai-deep-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          match,
          weights,
          userFeedbackStats: {
            accuracy: `${accuracyRate}%`,
            total: totalFeedbackCount,
          },
        }),
      });
      const data = await res.json();
      if (data?.analysis) {
        setAiReport(data.analysis);
      }
    } catch (e) {
      console.error('Error fetching AI analysis:', e);
    } finally {
      setIsLoadingAi(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white relative flex items-start justify-between">
          <div>
            <div className="flex items-center space-x-2 text-xs text-lime-400 font-semibold mb-1">
              <span>{match.tournament}</span>
              <span>•</span>
              <span>{match.round}</span>
              <span>•</span>
              <span>{match.surface} Court</span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-white">
              {player1.name} <span className="text-slate-400 font-normal">vs</span> {player2.name}
            </h3>
            <p className="text-xs text-slate-300 mt-1">
              Pronóstico Estadístico: <strong className="text-emerald-400">{predicted.name}</strong> ({aiPrediction.winProbability}% probabilidad calculada)
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-6 pt-3">
          <button
            onClick={() => setActiveTab('ai')}
            className={`flex items-center space-x-1.5 pb-3 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'ai'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Desglose Estadístico Cuantitativo (15 Factores)</span>
          </button>
          <button
            onClick={() => setActiveTab('h2h')}
            className={`flex items-center space-x-1.5 pb-3 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'h2h'
                ? 'border-lime-500 text-lime-600 dark:text-lime-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Historial H2H ({h2h.p1Wins}-{h2h.p2Wins})</span>
          </button>
          <button
            onClick={() => setActiveTab('stats')}
            className={`flex items-center space-x-1.5 pb-3 px-3 text-xs sm:text-sm font-bold border-b-2 transition ${
              activeTab === 'stats'
                ? 'border-lime-500 text-lime-600 dark:text-lime-400'
                : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart2 className="w-4 h-4" />
            <span>Gráficos y Estadísticas</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-800 dark:text-slate-200">
          {/* TAB 1: AI Deep Analysis */}
          {activeTab === 'ai' && (
            <div className="space-y-5">
              {/* Prediction Summary Card */}
              <div className="p-4 rounded-2xl bg-lime-500/10 border border-lime-500/30 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center space-x-3">
                  <div className="p-3 rounded-2xl bg-lime-500 text-slate-950">
                    <Trophy className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="text-xs uppercase font-extrabold text-lime-600 dark:text-lime-400">
                      Ganador Pronosticado
                    </span>
                    <h4 className="text-lg font-black text-slate-900 dark:text-white">
                      {predicted.name}
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Marcador proyectado: <strong className="text-slate-700 dark:text-slate-200">{aiPrediction.expectedSets} en sets</strong>
                    </span>
                  </div>
                </div>
                <div className="text-center sm:text-right">
                  <div className="text-3xl font-black text-lime-600 dark:text-lime-400">
                    {aiPrediction.winProbability}%
                  </div>
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Nivel de Confianza: <span className="uppercase">{aiPrediction.confidenceTier}</span>
                  </div>
                </div>
              </div>

              {/* Factors list */}
              <div>
                <h5 className="font-bold text-sm text-slate-900 dark:text-white mb-2 flex items-center">
                  <Zap className="w-4 h-4 mr-1.5 text-indigo-400" />
                  Factores Clave del Modelo Estadístico:
                </h5>
                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {aiPrediction.keyFactors.map((factor, idx) => (
                    <li key={idx} className="flex items-start space-x-2 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-700/60">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{factor}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Feature contributions breakdown */}
              <div>
                <h5 className="font-bold text-sm text-slate-900 dark:text-white mb-2 flex items-center">
                  <Target className="w-4 h-4 mr-1.5 text-emerald-500" />
                  Distribución de Aportación de Variables en este Partido:
                </h5>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-center text-xs">
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Elo Superficie</span>
                    <span className="font-bold text-emerald-500 font-mono text-sm">{aiPrediction.featureContributions.surfaceElo || 14}%</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">H2H Directo</span>
                    <span className="font-bold text-indigo-400 font-mono text-sm">{aiPrediction.featureContributions.h2hSurface || 12}%</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Fatiga y Pista</span>
                    <span className="font-bold text-cyan-500 font-mono text-sm">{aiPrediction.featureContributions.fatigueRest || 11}%</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Clutch Breaks</span>
                    <span className="font-bold text-rose-500 font-mono text-sm">{aiPrediction.featureContributions.breakPointClutch || 10}%</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Resto & 2º Saque</span>
                    <span className="font-bold text-indigo-500 font-mono text-sm">{aiPrediction.featureContributions.returnPressure || 9}%</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 block">Ranking ATP</span>
                    <span className="font-bold text-sky-500 font-mono text-sm">{aiPrediction.featureContributions.ranking || 8}%</span>
                  </div>
                </div>
              </div>

              {/* Statistical Quantitative Deep Analysis */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-emerald-500" />
                    <h5 className="font-bold text-sm text-slate-900 dark:text-white">
                      Informe Matemático y Desglose Estadístico
                    </h5>
                  </div>
                  <button
                    onClick={handleFetchAiReport}
                    disabled={isLoadingAi}
                    className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white transition shadow-xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingAi ? 'animate-spin' : ''}`} />
                    <span>{aiReport ? 'Actualizar Cálculo' : 'Calcular Desglose Matemático'}</span>
                  </button>
                </div>

                {isLoadingAi ? (
                  <div className="py-6 text-center text-xs text-slate-500 flex flex-col items-center space-y-2">
                    <RefreshCw className="w-6 h-6 animate-spin text-emerald-500" />
                    <span>Procesando modelo estadístico multi-variable y matrices de juego...</span>
                  </div>
                ) : aiReport ? (
                  <div className="text-xs leading-relaxed whitespace-pre-line text-slate-700 dark:text-slate-300 font-sans p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    {aiReport}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                    {aiPrediction.tacticalAnalysis}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: H2H History */}
          {activeTab === 'h2h' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center">
                <span className="text-xs uppercase font-extrabold text-slate-400">
                  Enfrentamientos Previos Oficiales (Head to Head)
                </span>
                <div className="flex items-center justify-center space-x-6 my-3">
                  <div className="text-right">
                    <div className="text-sm font-black text-slate-900 dark:text-white">{player1.shortName}</div>
                    <div className="text-2xl font-black text-lime-600 dark:text-lime-400">{h2h.p1Wins}</div>
                  </div>
                  <div className="text-xl font-bold text-slate-400">-</div>
                  <div className="text-left">
                    <div className="text-sm font-black text-slate-900 dark:text-white">{player2.shortName}</div>
                    <div className="text-2xl font-black text-slate-600 dark:text-slate-300">{h2h.p2Wins}</div>
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Total de duelos directos: {h2h.p1Wins + h2h.p2Wins} partidos
                </p>
              </div>

              <h5 className="font-bold text-sm text-slate-900 dark:text-white">
                Partidos Anteriores Registrados:
              </h5>
              {h2h.matches.length > 0 ? (
                <div className="space-y-2">
                  {h2h.matches.map((m, idx) => {
                    const winnerName = m.winnerId === player1.id ? player1.name : player2.name;
                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700 flex flex-wrap items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">
                            {m.tournament}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {m.date} • Pista: {m.surface}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold text-lime-600 dark:text-lime-400">
                            Ganó: {winnerName}
                          </div>
                          <div className="font-mono text-slate-700 dark:text-slate-300 font-bold">
                            {m.score}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
                  Primer enfrentamiento oficial en el circuito profesional ATP/WTA.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Detailed Statistics & Radar Comparison */}
          {activeTab === 'stats' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-center font-bold text-sm pb-2 border-b border-slate-200 dark:border-slate-800">
                <span className="text-lime-600 dark:text-lime-400">{player1.name}</span>
                <span className="text-sky-600 dark:text-sky-400">{player2.name}</span>
              </div>

              {/* Comparative Metrics Bars */}
              {[
                {
                  label: 'Ranking ATP / WTA (Menor es mejor)',
                  v1: `#${player1.stats.rank}`,
                  v2: `#${player2.stats.rank}`,
                  p1Better: player1.stats.rank < player2.stats.rank,
                  pct1: Math.min(100, Math.max(10, 100 - player1.stats.rank)),
                  pct2: Math.min(100, Math.max(10, 100 - player2.stats.rank)),
                },
                {
                  label: `1. Elo Rating en ${match.surface} (Pts Elo)`,
                  v1: `${player1.stats.surfaceElo || 2000} pts`,
                  v2: `${player2.stats.surfaceElo || 2000} pts`,
                  p1Better: (player1.stats.surfaceElo || 2000) >= (player2.stats.surfaceElo || 2000),
                  pct1: Math.min(100, Math.max(20, ((player1.stats.surfaceElo || 2000) - 1500) / 9)),
                  pct2: Math.min(100, Math.max(20, ((player2.stats.surfaceElo || 2000) - 1500) / 9)),
                },
                {
                  label: '2. Factor Clutch en Bolas de Break (%)',
                  v1: `${player1.stats.breakPointClutch || 62}%`,
                  v2: `${player2.stats.breakPointClutch || 62}%`,
                  p1Better: (player1.stats.breakPointClutch || 62) >= (player2.stats.breakPointClutch || 62),
                  pct1: player1.stats.breakPointClutch || 62,
                  pct2: player2.stats.breakPointClutch || 62,
                },
                {
                  label: '3. Horas en Pista (3D) y Fatiga Acumulada',
                  v1: `${player1.stats.hoursOnCourtLast3Days || 0}h (Fatiga: ${player1.stats.fatigueIndex || 25})`,
                  v2: `${player2.stats.hoursOnCourtLast3Days || 0}h (Fatiga: ${player2.stats.fatigueIndex || 25})`,
                  p1Better: (player1.stats.fatigueIndex || 25) <= (player2.stats.fatigueIndex || 25),
                  pct1: Math.max(15, 100 - (player1.stats.fatigueIndex || 25)),
                  pct2: Math.max(15, 100 - (player2.stats.fatigueIndex || 25)),
                },
                {
                  label: '4. Días de Descanso y Ventana de Viaje',
                  v1: `${player1.stats.restDays || 2} días`,
                  v2: `${player2.stats.restDays || 2} días`,
                  p1Better: (player1.stats.restDays || 2) >= (player2.stats.restDays || 2),
                  pct1: Math.min(100, (player1.stats.restDays || 2) * 25),
                  pct2: Math.min(100, (player2.stats.restDays || 2) * 25),
                },
                {
                  label: '5. Presión al Resto: Ptos 2º Saque Ganados',
                  v1: `${player1.stats.secondServePointsWon || 52}%`,
                  v2: `${player2.stats.secondServePointsWon || 52}%`,
                  p1Better: (player1.stats.secondServePointsWon || 52) >= (player2.stats.secondServePointsWon || 52),
                  pct1: player1.stats.secondServePointsWon || 52,
                  pct2: player2.stats.secondServePointsWon || 52,
                },
                {
                  label: `6. Eficacia en ${match.surface} (%)`,
                  v1: `${player1.stats.surfaceWinRate}%`,
                  v2: `${player2.stats.surfaceWinRate}%`,
                  p1Better: player1.stats.surfaceWinRate >= player2.stats.surfaceWinRate,
                  pct1: player1.stats.surfaceWinRate,
                  pct2: player2.stats.surfaceWinRate,
                },
                {
                  label: '7. Adaptación al Viento y Clima Exterior',
                  v1: `Sensibilidad ${player1.stats.windAltitudeSensitivity || 35}/100`,
                  v2: `Sensibilidad ${player2.stats.windAltitudeSensitivity || 35}/100`,
                  p1Better: (player1.stats.windAltitudeSensitivity || 35) <= (player2.stats.windAltitudeSensitivity || 35),
                  pct1: Math.max(20, 100 - (player1.stats.windAltitudeSensitivity || 35)),
                  pct2: Math.max(20, 100 - (player2.stats.windAltitudeSensitivity || 35)),
                },
                {
                  label: '8. Momentum en Vivo y Dinámica Reciente',
                  v1: `Índice ${player1.stats.liveMomentumIndex || 50}/100`,
                  v2: `Índice ${player2.stats.liveMomentumIndex || 50}/100`,
                  p1Better: (player1.stats.liveMomentumIndex || 50) >= (player2.stats.liveMomentumIndex || 50),
                  pct1: player1.stats.liveMomentumIndex || 50,
                  pct2: player2.stats.liveMomentumIndex || 50,
                },
                {
                  label: '9. Puntos a Defender en este Torneo',
                  v1: `${player1.stats.pointsToDefend || 90} pts`,
                  v2: `${player2.stats.pointsToDefend || 90} pts`,
                  p1Better: (player1.stats.pointsToDefend || 90) >= (player2.stats.pointsToDefend || 90),
                  pct1: Math.min(100, Math.max(15, (player1.stats.pointsToDefend || 90) / 7)),
                  pct2: Math.min(100, Math.max(15, (player2.stats.pointsToDefend || 90) / 7)),
                },
                {
                  label: '10. Victorias últimos 10 partidos (%)',
                  v1: `${player1.stats.overallWinRateLast10}%`,
                  v2: `${player2.stats.overallWinRateLast10}%`,
                  p1Better: player1.stats.overallWinRateLast10 >= player2.stats.overallWinRateLast10,
                  pct1: player1.stats.overallWinRateLast10,
                  pct2: player2.stats.overallWinRateLast10,
                },
                {
                  label: '11. Primer Servicio (%)',
                  v1: `${player1.stats.firstServePercentage}%`,
                  v2: `${player2.stats.firstServePercentage}%`,
                  p1Better: player1.stats.firstServePercentage >= player2.stats.firstServePercentage,
                  pct1: player1.stats.firstServePercentage,
                  pct2: player2.stats.firstServePercentage,
                },
                {
                  label: '12. Bolas de Break Salvadas (%)',
                  v1: `${player1.stats.breakPointsSavedPercentage}%`,
                  v2: `${player2.stats.breakPointsSavedPercentage}%`,
                  p1Better: player1.stats.breakPointsSavedPercentage >= player2.stats.breakPointsSavedPercentage,
                  pct1: player1.stats.breakPointsSavedPercentage,
                  pct2: player2.stats.breakPointsSavedPercentage,
                },
                {
                  label: '13. Aces por Partido (Media)',
                  v1: `${player1.stats.acesPerMatch}`,
                  v2: `${player2.stats.acesPerMatch}`,
                  p1Better: player1.stats.acesPerMatch >= player2.stats.acesPerMatch,
                  pct1: Math.min(100, player1.stats.acesPerMatch * 8),
                  pct2: Math.min(100, player2.stats.acesPerMatch * 8),
                },
              ].map((metric, i) => (
                <div key={i} className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200/60 dark:border-slate-700/60 text-xs">
                  <div className="flex justify-between items-center mb-1">
                    <span className={`font-bold font-mono ${metric.p1Better ? 'text-lime-600 dark:text-lime-400 font-extrabold' : 'text-slate-600 dark:text-slate-400'}`}>
                      {metric.v1}
                    </span>
                    <span className="text-slate-500 font-medium text-[11px]">{metric.label}</span>
                    <span className={`font-bold font-mono ${!metric.p1Better ? 'text-sky-600 dark:text-sky-400 font-extrabold' : 'text-slate-600 dark:text-slate-400'}`}>
                      {metric.v2}
                    </span>
                  </div>
                  {/* Two opposing progress bars */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden flex justify-end">
                      <div
                        className="bg-lime-500 h-full rounded-full transition-all"
                        style={{ width: `${metric.pct1}%` }}
                      />
                    </div>
                    <div className="bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-sky-500 h-full rounded-full transition-all"
                        style={{ width: `${metric.pct2}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white dark:bg-slate-800 dark:hover:bg-slate-700 transition"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
