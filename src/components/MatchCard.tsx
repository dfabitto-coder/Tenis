import React, { useState } from 'react';
import { TennisMatch, getMatchCircuit } from '../types/tennis';
import { getMatchScheduleInfo } from '../utils/dateFormatter';
import { MatchOddsComparison, getOrCreateMatchOdds, RiskProfileSettings, SemaphoreThresholds } from '../services/oddsService';
import {
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Clock,
  Sparkles,
  Zap,
  Layers,
  Wind,
  Target,
  Award,
  Activity,
  CheckCircle2,
  Calendar,
  MinusCircle,
  AlertTriangle,
  Bot,
  TrendingUp,
  DollarSign,
  Star,
} from 'lucide-react';

interface MatchCardProps {
  match: TennisMatch;
  rankIndex: number;
  onFeedback: (match: TennisMatch, feedback: 'hit' | 'miss' | 'void') => void;
  onResetFeedback: (match: TennisMatch) => void;
  oddsComparison?: MatchOddsComparison;
  riskSettings?: RiskProfileSettings;
  semaphoreThresholds?: SemaphoreThresholds;
}

export const MatchCard: React.FC<MatchCardProps> = ({
  match,
  rankIndex,
  onFeedback,
  onResetFeedback,
  oddsComparison,
  riskSettings,
  semaphoreThresholds,
}) => {
  const [showAnalysis, setShowAnalysis] = useState(false);
  const { player1, player2, aiPrediction, liveScore, h2h, userFeedback, courtConditions } = match;

  // Guarantee that every single match has Bet365 and Pinnacle odds comparison using active risk and semaphore settings
  const effectiveOdds = oddsComparison || getOrCreateMatchOdds(match, undefined, undefined, riskSettings, semaphoreThresholds);

  const circuit = getMatchCircuit(match);
  const isP1Predicted = aiPrediction.predictedWinnerId === player1.id;
  const predicted = isP1Predicted ? player1 : player2;
  const underdog = isP1Predicted ? player2 : player1;
  const prob = aiPrediction.winProbability;

  // Complete schedule & local timezone calculation
  const scheduleInfo = getMatchScheduleInfo(match.isoDate || (match as any).isoDate, match.scheduledTime);
  const isCompleted = match.status === 'finished' || (Boolean(userFeedback) && userFeedback !== 'pending') || Boolean(match.finalScore);

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 shadow-xs hover:border-slate-300 dark:hover:border-slate-700 transition-all flex flex-col justify-between">
      <div>
        {/* Header: Tournament + Circuit + Surface */}
        <div className="flex items-center justify-between gap-1.5 text-xs mb-2.5 pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center space-x-1.5 min-w-0 flex-wrap">
            {rankIndex <= 5 ? (
              <span className="text-[10px] font-black px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30 shrink-0 flex items-center space-x-1" title="Uno de los 5 pronósticos de mayor probabilidad estadística">
                <span>TOP {rankIndex}</span>
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px] flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700" title={`Partido #${rankIndex} del circuito`}>
                #{rankIndex}
              </span>
            )}
            <span
              className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded border shrink-0 ${
                circuit === 'WTA'
                  ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800'
                  : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800'
              }`}
            >
              {circuit}
            </span>
            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs sm:text-sm break-words">
              {match.tournament}
            </span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
              {match.surface === 'Hard' ? 'Dura' : match.surface === 'Clay' ? 'Tierra' : 'Hierba'}
            </span>
          </div>

          {isCompleted ? (
            <span className="flex items-center text-[10px] font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 shrink-0">
              FINALIZADO
            </span>
          ) : match.status === 'live' ? (
            <span className="flex items-center text-[10px] font-extrabold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping mr-1" />
              EN DIRECTO
            </span>
          ) : match.isPostponed || match.scheduledTime?.includes('Pospuesto') || match.scheduledTime?.includes('Lluvia') ? (
            <span className="flex items-center text-[10px] font-extrabold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-700 shrink-0 shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1 animate-pulse" />
              Pospuesto / Lluvia
            </span>
          ) : null}
        </div>

        {/* Validation Outcome Banner (Acertado / Fallido / Anulado) */}
        {userFeedback && userFeedback !== 'pending' && (
          <div
            className={`mb-2.5 p-2 rounded-lg text-xs flex flex-wrap items-center justify-between gap-1 border ${
              userFeedback === 'hit'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-medium'
                : userFeedback === 'miss'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300 font-medium'
                : 'bg-slate-500/10 border-slate-500/30 text-slate-700 dark:text-slate-300 font-medium'
            }`}
          >
            <div className="flex items-center space-x-1.5 font-bold text-[11px] sm:text-xs">
              {userFeedback === 'hit' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Pronóstico Acertado</span>
                </>
              ) : userFeedback === 'miss' ? (
                <>
                  <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="uppercase tracking-wider text-rose-700 dark:text-rose-400">Pronóstico Fallido</span>
                </>
              ) : (
                <>
                  <MinusCircle className="w-4 h-4 text-slate-500 shrink-0" />
                  <span className="uppercase tracking-wider">Empate / Retiro</span>
                </>
              )}
            </div>
            <div className="text-[11px] font-mono">
              {userFeedback === 'hit' ? (
                <span>Ganó: <strong className="font-bold text-slate-900 dark:text-white">{match.actualWinnerName || predicted.name}</strong></span>
              ) : userFeedback === 'miss' ? (
                <span>Ganó: <strong className="font-bold text-slate-900 dark:text-white">{match.actualWinnerName || underdog.name}</strong> (Predicho: {predicted.name})</span>
              ) : (
                <span>No penaliza</span>
              )}
              {match.finalScore && <span className="ml-1 text-slate-500">[{match.finalScore}]</span>}
            </div>
          </div>
        )}

        {/* Dedicated Local Time & Match Day Banner (Never truncated on mobile) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 mb-3 rounded-lg bg-slate-50 dark:bg-slate-900/90 border border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center space-x-2 min-w-0 flex-wrap text-xs">
            <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {scheduleInfo.day}
            </span>
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span className="font-extrabold text-emerald-700 dark:text-emerald-400 font-mono text-xs sm:text-sm">
              {scheduleInfo.localTime}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
              (Tu hora local)
            </span>
          </div>

          {isCompleted ? (
            <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
              Partido Concluido {match.finalScore ? `• ${match.finalScore}` : ''}
            </span>
          ) : match.status === 'live' ? (
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
              Sets en progreso
            </span>
          ) : scheduleInfo.countdown ? (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 shrink-0">
              {scheduleInfo.countdown}
            </span>
          ) : (
            <span className="text-[10px] text-slate-400 shrink-0">
              {match.round}
            </span>
          )}
        </div>

        {/* Players Confrontation Layout - Fully responsive for mobile */}
        <div className="space-y-1.5 mb-3.5">
          {/* Player 1 Row */}
          <div
            className={`flex items-center justify-between p-2 rounded-lg transition ${
              isP1Predicted
                ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60'
                : 'bg-slate-50/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800/80 text-slate-600 dark:text-slate-400'
            }`}
          >
            <div className="flex items-center space-x-1.5 min-w-0 pr-2 flex-wrap gap-y-1">
              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {player1.stats.rank > 0 ? `#${player1.stats.rank}` : '#N/D'}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white break-words">
                {player1.name}
              </span>
              {player1.stats.hand === 'Left' && (
                <span className="text-[9px] px-1 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold shrink-0">
                  Zurdo
                </span>
              )}
              {isP1Predicted && (
                <span className="text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                  Favorito
                </span>
              )}
            </div>

            <div className="flex items-center space-x-2 shrink-0 text-[10px] font-mono text-slate-400">
              {typeof player1.stats.hoursOnCourtLast3Days === 'number' && player1.stats.hoursOnCourtLast3Days > 0 && (
                <span title={`Carga real ESPN últimos 3 días: ${player1.stats.hoursOnCourtLast3Days}h`}>
                  {player1.stats.hoursOnCourtLast3Days}h
                </span>
              )}
              <span className="font-bold">{player1.stats.countryCode}</span>
            </div>
          </div>

          {/* Player 2 Row */}
          <div
            className={`flex items-center justify-between p-2 rounded-lg transition ${
              !isP1Predicted
                ? 'bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-800/60'
                : 'bg-slate-50/60 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800/80 text-slate-600 dark:text-slate-400'
            }`}
          >
            <div className="flex items-center space-x-1.5 min-w-0 pr-2 flex-wrap gap-y-1">
              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {player2.stats.rank > 0 ? `#${player2.stats.rank}` : '#N/D'}
              </span>
              <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white break-words">
                {player2.name}
              </span>
              {player2.stats.hand === 'Left' && (
                <span className="text-[9px] px-1 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold shrink-0">
                  Zurdo
                </span>
              )}
              {!isP1Predicted && (
                <span className="text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                  Favorito
                </span>
              )}
            </div>

            <div className="flex items-center space-x-2 shrink-0 text-[10px] font-mono text-slate-400">
              {typeof player2.stats.hoursOnCourtLast3Days === 'number' && player2.stats.hoursOnCourtLast3Days > 0 && (
                <span title={`Carga real ESPN últimos 3 días: ${player2.stats.hoursOnCourtLast3Days}h`}>
                  {player2.stats.hoursOnCourtLast3Days}h
                </span>
              )}
              <span className="font-bold">{player2.stats.countryCode}</span>
            </div>
          </div>
        </div>

        {/* Probability & Data Quality Bar */}
        <div className="mb-3 px-1">
          <div className="flex justify-between items-center text-[11px] mb-1 gap-2 flex-wrap">
            <div className="flex items-center space-x-1.5">
              <span className="text-slate-500 font-medium">
                Probabilidad proyectada:
              </span>
              {(aiPrediction.dataQuality || match.dataQuality) === 'estimated' && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  Datos incompletos · Bloqueado
                </span>
              )}
              {(aiPrediction.dataQuality || match.dataQuality) === 'partial' && (
                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  Solo ranking ESPN
                </span>
              )}
            </div>
            <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono text-xs">
              {predicted.shortName} <span className="text-slate-900 dark:text-white">{prob}%</span>
            </span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden flex">
            <div
              className="bg-emerald-600 dark:bg-emerald-500 h-full transition-all duration-300 rounded-full"
              style={{ width: `${prob}%` }}
            />
          </div>
        </div>

        {/* Cuadro de Semáforo con Cuotas Reales & Consenso Multicasa (🔴🟡🟢 + Casa + Cuota + Probabilidad + Ventaja + Monto Kelly) */}
        {effectiveOdds && (
          <div className="mb-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 text-xs overflow-hidden shadow-xs">
            {/* Header del Cuadro de Valor */}
            <div className="p-2 sm:px-3 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <div className="flex items-center space-x-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                <span className="font-extrabold text-slate-800 dark:text-slate-200">
                  Cuotas de Mercado & Semáforo de Valor
                </span>
                {effectiveOdds.isLiveApi || effectiveOdds.oddsSource === 'the_odds_api' ? (
                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    En Vivo (The Odds API)
                  </span>
                ) : effectiveOdds.oddsSource === 'fallback_1' ? (
                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                    Respaldo (Polymarket)
                  </span>
                ) : effectiveOdds.oddsSource === 'fallback_2' ? (
                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                    Respaldo (Bet Better)
                  </span>
                ) : (
                  <span className="text-[9px] font-medium px-1.5 py-0.2 rounded bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                    cuota estimada
                  </span>
                )}
              </div>

              {/* Promedio del Consenso de Casas */}
              <div className="flex items-center space-x-1 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                <span>{effectiveOdds.oddsSource === 'model_approx' ? 'Modelo:' : 'Promedio Consenso:'}</span>
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  @{effectiveOdds.consensus.p1.toFixed(2)} / @{effectiveOdds.consensus.p2.toFixed(2)}
                </span>
                {effectiveOdds.consensus.count > 0 && (
                  <span className="text-[9px] text-slate-400">({effectiveOdds.consensus.count} casas)</span>
                )}
              </div>
            </div>

            {/* Casas de apuestas disponibles en tiempo real (Pinnacle, Bet365, DraftKings, FanDuel, 1xBet, etc.) */}
            {effectiveOdds.availableBookmakers && effectiveOdds.availableBookmakers.length > 0 && (
              <div className="px-2.5 py-1.5 bg-white/50 dark:bg-slate-900/40 border-b border-slate-100 dark:border-slate-800/60 flex items-center gap-1.5 overflow-x-auto text-[10px] font-mono">
                <span className="text-slate-400 font-sans text-[9px] uppercase font-bold shrink-0">
                  Casas ({effectiveOdds.availableBookmakers.length}):
                </span>
                {effectiveOdds.availableBookmakers.map((b) => {
                  const isBestForP1 = b.p1 === effectiveOdds.bestOptionP1.odd;
                  const isBestForP2 = b.p2 === effectiveOdds.bestOptionP2.odd;
                  const isTopHouse = isBestForP1 || isBestForP2;
                  const isOutlier = b.isOutlierP1 || b.isOutlierP2;

                  return (
                    <span
                      key={b.key}
                      className={`px-1.5 py-0.5 rounded shrink-0 border flex items-center space-x-1 ${
                        isOutlier
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold'
                          : isTopHouse
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold'
                          : 'bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                      title={`${b.name} - Cuotas: ${player1.name} @${b.p1.toFixed(2)} | ${player2.name} @${b.p2.toFixed(2)}${
                        isOutlier ? ' (Cuota Atípica >20% discrepancia con la mediana)' : ''
                      }`}
                    >
                      <span>{b.name}:</span>
                      <span>@{b.p1.toFixed(2)} / @{b.p2.toFixed(2)}</span>
                      {isOutlier ? (
                        <span className="text-[9px] bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 px-1 rounded font-extrabold" title="Cuota Atípica (>20% discrepancia con la mediana)">⚠️ Atípica</span>
                      ) : isTopHouse ? (
                        <span className="text-amber-500 font-black">★</span>
                      ) : null}
                    </span>
                  );
                })}
              </div>
            )}

            {/* Opciones con Semáforo (🔴🟡🟢 + Casa + Cuota + Probabilidad + Ventaja + Monto Kelly) */}
            <div className="p-2 space-y-2">
              {/* Opción 1: Jugador 1 */}
              <div
                className={`p-2 rounded-lg border transition ${
                  effectiveOdds.bestOptionP1.status === 'APOSTAR'
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800/80'
                    : effectiveOdds.bestOptionP1.status === 'DUDOSO'
                    ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60'
                    : 'bg-white dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  {/* Izquierda: Semáforo + Jugador + Casa */}
                  <div className="flex items-center space-x-2 min-w-0">
                    {/* Semáforo 🔴🟡🟢 */}
                    {effectiveOdds.bestOptionP1.status === 'APOSTAR' ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-black text-[10px] bg-emerald-500 text-white shadow-xs shrink-0">
                        <span>🟢 APOSTAR</span>
                      </span>
                    ) : effectiveOdds.bestOptionP1.status === 'DUDOSO' ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-500 text-white shadow-xs shrink-0">
                        <span>🟡 DUDOSO</span>
                      </span>
                    ) : (
                      <div className="flex flex-col items-start shrink-0">
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-semibold text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          <span>🔴 NO APOSTAR</span>
                        </span>
                        {effectiveOdds.bestOptionP1.profileFailureReasons && effectiveOdds.bestOptionP1.profileFailureReasons.length > 0 && (
                          <span
                            className="text-[9px] text-slate-400 font-mono mt-0.5 leading-tight"
                            title={effectiveOdds.bestOptionP1.profileFailureReasons.join(' • ')}
                          >
                            {effectiveOdds.bestOptionP1.profileFailureReasons[0]}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Jugador + Casa que da la mejor cuota */}
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-white text-xs truncate">
                          Gana {player1.shortName || player1.name}
                        </span>
                        {effectiveOdds.oddsSource === 'model_approx' ? (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            Ref. modelo
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-extrabold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Casa: {effectiveOdds.bestOptionP1.bookmaker}
                          </span>
                        )}
                        {effectiveOdds.bestOptionP1.isOutlierOdd && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                            title={effectiveOdds.bestOptionP1.outlierWarning}
                          >
                            ⚠️ Cuota Atípica (Stake Consenso)
                          </span>
                        )}
                        {effectiveOdds.bestOptionP1.isDoubleSignal && (
                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-400 text-slate-900 shadow-xs flex items-center space-x-0.5">
                            <Star className="w-2.5 h-2.5 fill-slate-900" />
                            <span>DOBLE SEÑAL</span>
                          </span>
                        )}
                        {!effectiveOdds.bestOptionP1.isDoubleSignal && effectiveOdds.bestOptionP1.beatsPinnacleFair && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300">
                            ⚡ Bate Pinnacle (+{effectiveOdds.bestOptionP1.pinnacleEdge}%)
                          </span>
                        )}
                      </div>
                      {effectiveOdds.pinnacleBenchmark?.hasPinnacle && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          Pinnacle Justa: @{effectiveOdds.pinnacleBenchmark.fairOddP1.toFixed(2)} ({effectiveOdds.pinnacleBenchmark.fairProbP1}%)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Derecha: Cuota + Ventaja + Monto Kelly */}
                  <div className="flex items-center space-x-3 text-right shrink-0 font-mono text-[11px] self-end sm:self-auto">
                    {/* Cuota Mejor vs Consenso */}
                    <div>
                      <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                        @{effectiveOdds.bestOptionP1.odd.toFixed(2)}
                      </div>
                      {effectiveOdds.consensus.count > 0 && (
                        <div className="text-[9px] text-slate-400">
                          Consenso @{effectiveOdds.bestOptionP1.consensusOdd.toFixed(2)}
                        </div>
                      )}
                    </div>

                    {/* Probabilidad App vs Implícita */}
                    <div className="text-left sm:text-right">
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        {effectiveOdds.bestOptionP1.appProb}% <span className="text-slate-400 font-normal">app</span>
                      </div>
                      <div className="text-[9px] text-slate-500">
                        vs {effectiveOdds.bestOptionP1.impliedProb}% cuota
                      </div>
                    </div>

                    {/* Ventaja Matemática % */}
                    <div className="min-w-[68px]">
                      {(() => {
                        const opt = effectiveOdds.bestOptionP1;
                        const isFallback = !effectiveOdds.isLiveApi;
                        const isOutOfRange = !isFallback && (opt.isEdgeOutOfRange || opt.edge > 7.0);
                        return (
                          <>
                            <span
                              className={`inline-block font-black text-xs px-1.5 py-0.5 rounded ${
                                isFallback
                                  ? 'text-slate-400 font-medium'
                                  : isOutOfRange
                                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-[10px] font-bold'
                                  : opt.status === 'APOSTAR'
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-extrabold'
                                  : opt.status === 'DUDOSO'
                                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  : 'text-slate-500'
                              }`}
                              title={
                                isFallback
                                  ? 'Sin cuota real multicasa para calcular ventaja'
                                  : isOutOfRange
                                  ? 'Ventaja bloqueada por superar el límite máximo fiable (+7.0%)'
                                  : undefined
                              }
                            >
                              {isFallback
                                ? '—'
                                : isOutOfRange
                                ? 'Fuera de rango'
                                : `${opt.edge >= 0 ? '+' : ''}${opt.edge.toFixed(1)}%`}
                            </span>
                            <div className="text-[9px] text-slate-400">
                              {effectiveOdds.oddsSource === 'model_approx'
                                ? 'Sin casa'
                                : isFallback
                                ? 'Respaldo'
                                : isOutOfRange
                                ? '>7% bloq.'
                                : 'Ventaja'}
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    {/* Monto Kelly */}
                    <div className="min-w-[70px] text-right">
                      <div
                        className={`font-black text-xs ${
                          effectiveOdds.bestOptionP1.status === 'APOSTAR'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : effectiveOdds.bestOptionP1.status === 'DUDOSO'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {effectiveOdds.bestOptionP1.status === 'APOSTAR'
                          ? `${effectiveOdds.bestOptionP1.kellyStakeUnits} u`
                          : effectiveOdds.bestOptionP1.status === 'DUDOSO'
                          ? `${effectiveOdds.bestOptionP1.kellyStakeUnits} u`
                          : '0.0 u'}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {effectiveOdds.bestOptionP1.status === 'APOSTAR'
                          ? `Kelly (${effectiveOdds.bestOptionP1.kellyStakePercent}%)`
                          : 'Sin monto'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Opción 2: Jugador 2 */}
              <div
                className={`p-2 rounded-lg border transition ${
                  effectiveOdds.bestOptionP2.status === 'APOSTAR'
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800/80'
                    : effectiveOdds.bestOptionP2.status === 'DUDOSO'
                    ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60'
                    : 'bg-white dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  {/* Izquierda: Semáforo + Jugador + Casa */}
                  <div className="flex items-center space-x-2 min-w-0">
                    {/* Semáforo 🔴🟡🟢 */}
                    {effectiveOdds.bestOptionP2.status === 'APOSTAR' ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-black text-[10px] bg-emerald-500 text-white shadow-xs shrink-0">
                        <span>🟢 APOSTAR</span>
                      </span>
                    ) : effectiveOdds.bestOptionP2.status === 'DUDOSO' ? (
                      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-500 text-white shadow-xs shrink-0">
                        <span>🟡 DUDOSO</span>
                      </span>
                    ) : (
                      <div className="flex flex-col items-start shrink-0">
                        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-semibold text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          <span>🔴 NO APOSTAR</span>
                        </span>
                        {effectiveOdds.bestOptionP2.profileFailureReasons && effectiveOdds.bestOptionP2.profileFailureReasons.length > 0 && (
                          <span
                            className="text-[9px] text-slate-400 font-mono mt-0.5 leading-tight"
                            title={effectiveOdds.bestOptionP2.profileFailureReasons.join(' • ')}
                          >
                            {effectiveOdds.bestOptionP2.profileFailureReasons[0]}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Jugador + Casa que da la mejor cuota */}
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-white text-xs truncate">
                          Gana {player2.shortName || player2.name}
                        </span>
                        {effectiveOdds.oddsSource === 'model_approx' ? (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                            Ref. modelo
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-extrabold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Casa: {effectiveOdds.bestOptionP2.bookmaker}
                          </span>
                        )}
                        {effectiveOdds.bestOptionP2.isOutlierOdd && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                            title={effectiveOdds.bestOptionP2.outlierWarning}
                          >
                            ⚠️ Cuota Atípica (Stake Consenso)
                          </span>
                        )}
                        {effectiveOdds.bestOptionP2.isDoubleSignal && (
                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-400 text-slate-900 shadow-xs flex items-center space-x-0.5">
                            <Star className="w-2.5 h-2.5 fill-slate-900" />
                            <span>DOBLE SEÑAL</span>
                          </span>
                        )}
                        {!effectiveOdds.bestOptionP2.isDoubleSignal && effectiveOdds.bestOptionP2.beatsPinnacleFair && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300">
                            ⚡ Bate Pinnacle (+{effectiveOdds.bestOptionP2.pinnacleEdge}%)
                          </span>
                        )}
                      </div>
                      {effectiveOdds.pinnacleBenchmark?.hasPinnacle && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          Pinnacle Justa: @{effectiveOdds.pinnacleBenchmark.fairOddP2.toFixed(2)} ({effectiveOdds.pinnacleBenchmark.fairProbP2}%)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Derecha: Cuota + Ventaja + Monto Kelly */}
                  <div className="flex items-center space-x-3 text-right shrink-0 font-mono text-[11px] self-end sm:self-auto">
                    {/* Cuota Mejor vs Consenso */}
                    <div>
                      <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                        @{effectiveOdds.bestOptionP2.odd.toFixed(2)}
                      </div>
                      {effectiveOdds.consensus.count > 0 && (
                        <div className="text-[9px] text-slate-400">
                          Consenso @{effectiveOdds.bestOptionP2.consensusOdd.toFixed(2)}
                        </div>
                      )}
                    </div>

                    {/* Probabilidad App vs Implícita */}
                    <div className="text-left sm:text-right">
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        {effectiveOdds.bestOptionP2.appProb}% <span className="text-slate-400 font-normal">app</span>
                      </div>
                      <div className="text-[9px] text-slate-500">
                        vs {effectiveOdds.bestOptionP2.impliedProb}% cuota
                      </div>
                    </div>

                    {/* Ventaja Matemática % */}
                    <div className="min-w-[68px]">
                      {(() => {
                        const opt = effectiveOdds.bestOptionP2;
                        const isFallback = !effectiveOdds.isLiveApi;
                        const isOutOfRange = !isFallback && (opt.isEdgeOutOfRange || opt.edge > 7.0);
                        return (
                          <>
                            <span
                              className={`inline-block font-black text-xs px-1.5 py-0.5 rounded ${
                                isFallback
                                  ? 'text-slate-400 font-medium'
                                  : isOutOfRange
                                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-[10px] font-bold'
                                  : opt.status === 'APOSTAR'
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-extrabold'
                                  : opt.status === 'DUDOSO'
                                  ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                  : 'text-slate-500'
                              }`}
                              title={
                                isFallback
                                  ? 'Sin cuota real multicasa para calcular ventaja'
                                  : isOutOfRange
                                  ? 'Ventaja bloqueada por superar el límite máximo fiable (+7.0%)'
                                  : undefined
                              }
                            >
                              {isFallback
                                ? '—'
                                : isOutOfRange
                                ? 'Fuera de rango'
                                : `${opt.edge >= 0 ? '+' : ''}${opt.edge.toFixed(1)}%`}
                            </span>
                            <div className="text-[9px] text-slate-400">
                              {effectiveOdds.oddsSource === 'model_approx'
                                ? 'Sin casa'
                                : isFallback
                                ? 'Respaldo'
                                : isOutOfRange
                                ? '>7% bloq.'
                                : 'Ventaja'}
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    {/* Monto Kelly */}
                    <div className="min-w-[70px] text-right">
                      <div
                        className={`font-black text-xs ${
                          effectiveOdds.bestOptionP2.status === 'APOSTAR'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : effectiveOdds.bestOptionP2.status === 'DUDOSO'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {effectiveOdds.bestOptionP2.status === 'APOSTAR'
                          ? `${effectiveOdds.bestOptionP2.kellyStakeUnits} u`
                          : effectiveOdds.bestOptionP2.status === 'DUDOSO'
                          ? `${effectiveOdds.bestOptionP2.kellyStakeUnits} u`
                          : '0.0 u'}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {effectiveOdds.bestOptionP2.status === 'APOSTAR'
                          ? `Kelly (${effectiveOdds.bestOptionP2.kellyStakePercent}%)`
                          : 'Sin monto'}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Benchmark Sharp Pinnacle (Cuota Justa Desmargenada) */}
            {effectiveOdds.pinnacleBenchmark?.hasPinnacle && (
              <div className="px-2.5 py-2 bg-indigo-50/70 dark:bg-indigo-950/40 border-t border-slate-200/70 dark:border-slate-800 text-[10px] flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center space-x-1.5 flex-wrap">
                  <span className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1">
                    <Star className="w-3 h-3 text-amber-500 fill-amber-400" />
                    <span>Benchmark Sharp Pinnacle:</span>
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    Cuota Justa: {player1.shortName || player1.name} <strong className="font-bold text-indigo-700 dark:text-indigo-300">@{effectiveOdds.pinnacleBenchmark.fairOddP1.toFixed(2)}</strong> ({effectiveOdds.pinnacleBenchmark.fairProbP1}%) | {player2.shortName || player2.name} <strong className="font-bold text-indigo-700 dark:text-indigo-300">@{effectiveOdds.pinnacleBenchmark.fairOddP2.toFixed(2)}</strong> ({effectiveOdds.pinnacleBenchmark.fairProbP2}%)
                  </span>
                  <span className="text-[9px] text-slate-400">
                    (Vig desmargenado: {effectiveOdds.pinnacleBenchmark.pinnacleVigPercent}%)
                  </span>
                </div>
                {(effectiveOdds.bestOptionP1.beatsPinnacleFair || effectiveOdds.bestOptionP2.beatsPinnacleFair) && (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-400 text-slate-900 shadow-xs">
                    ⚡ Ineficiencia vs Pinnacle detectada
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Action Strip: Validation & Technical Drawer */}
      <div>
        <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs gap-2">
          {/* User Feedback validation */}
          <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
            {userFeedback === 'pending' ? (
              <>
                <button
                  onClick={() => onFeedback(match, 'hit')}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white transition"
                  title="Registrar que el pronóstico acertó"
                >
                  <Check className="w-3 h-3" />
                  <span>Acertó</span>
                </button>
                <button
                  onClick={() => onFeedback(match, 'miss')}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-200 hover:bg-rose-600 hover:text-white text-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-rose-600 dark:hover:text-white transition"
                  title="Registrar que el pronóstico falló"
                >
                  <X className="w-3 h-3" />
                  <span>Falló</span>
                </button>
                <button
                  onClick={() => onFeedback(match, 'void')}
                  className="flex items-center space-x-1 px-2 py-1 rounded-md text-[11px] font-medium bg-slate-100 hover:bg-slate-700 hover:text-white text-slate-600 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white transition"
                  title="Registrar como empate, retiro por lesión o anulado (no penaliza el modelo)"
                >
                  <MinusCircle className="w-3 h-3" />
                  <span>Empate / Retiro</span>
                </button>
              </>
            ) : userFeedback === 'hit' ? (
              <div className="flex items-center space-x-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded">
                <CheckCircle2 className="w-3 h-3" />
                <span>Validado: Acierto</span>
                {match.autoValidated && (
                  <span className="inline-flex items-center space-x-0.5 text-[9px] font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-200/50 dark:bg-emerald-800/50 px-1 py-0.2 rounded ml-1">
                    <Bot className="w-2.5 h-2.5" />
                    <span>Auto</span>
                  </span>
                )}
                <button
                  onClick={() => onResetFeedback(match)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 ml-1 text-[10px] underline font-normal"
                >
                  editar
                </button>
              </div>
            ) : userFeedback === 'void' ? (
              <div className="flex items-center space-x-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                <MinusCircle className="w-3 h-3 text-slate-400" />
                <span>Validado: Empate / Retiro</span>
                {match.autoValidated && (
                  <span className="inline-flex items-center space-x-0.5 text-[9px] font-bold text-slate-600 dark:text-slate-300 bg-slate-200/60 dark:bg-slate-700/60 px-1 py-0.2 rounded ml-1">
                    <Bot className="w-2.5 h-2.5" />
                    <span>Auto</span>
                  </span>
                )}
                <button
                  onClick={() => onResetFeedback(match)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 ml-1 text-[10px] underline font-normal"
                >
                  editar
                </button>
              </div>
            ) : (
              <div className="flex items-center space-x-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded">
                <X className="w-3 h-3" />
                <span>Validado: Fallo</span>
                {match.autoValidated && (
                  <span className="inline-flex items-center space-x-0.5 text-[9px] font-bold text-rose-800 dark:text-rose-300 bg-rose-200/50 dark:bg-rose-800/50 px-1 py-0.2 rounded ml-1">
                    <Bot className="w-2.5 h-2.5" />
                    <span>Auto</span>
                  </span>
                )}
                <button
                  onClick={() => onResetFeedback(match)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 ml-1 text-[10px] underline font-normal"
                >
                  editar
                </button>
              </div>
            )}
          </div>

          {/* Drawer trigger */}
          <button
            onClick={() => setShowAnalysis(!showAnalysis)}
            className="flex items-center space-x-1 text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white font-medium transition"
          >
            <span>{showAnalysis ? 'Ocultar' : 'Factores reales'}</span>
            {showAnalysis ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Technical Drawer - Strictly real measured variables */}
        {showAnalysis && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 space-y-2.5 bg-slate-50 dark:bg-slate-900/70 p-3 rounded-lg">
            <p className="leading-relaxed text-slate-800 dark:text-slate-200">
              {aiPrediction.tacticalAnalysis}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[10px]">
              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">Ranking ATP/WTA</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {player1.stats.rank > 0 ? `#${player1.stats.rank}` : 'N/D'} vs {player2.stats.rank > 0 ? `#${player2.stats.rank}` : 'N/D'}
                </span>
              </div>

              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">Elo en {match.surface}</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  {player1.stats.surfaceElo ?? 'N/D'} vs {player2.stats.surfaceElo ?? 'N/D'}
                </span>
              </div>

              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">H2H Verificado</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {h2h.isVerified ? `${h2h.p1Wins} - ${h2h.p2Wins}` : 'Sin registro'}
                </span>
              </div>

              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">Carga ESPN (3 días)</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {typeof player1.stats.hoursOnCourtLast3Days === 'number' ? `${player1.stats.hoursOnCourtLast3Days}h` : 'N/D'} vs{' '}
                  {typeof player2.stats.hoursOnCourtLast3Days === 'number' ? `${player2.stats.hoursOnCourtLast3Days}h` : 'N/D'}
                </span>
              </div>

              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">Eficacia Superficie</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {typeof player1.stats.surfaceWinRate === 'number' ? `${player1.stats.surfaceWinRate}%` : 'N/D'} vs{' '}
                  {typeof player2.stats.surfaceWinRate === 'number' ? `${player2.stats.surfaceWinRate}%` : 'N/D'}
                </span>
              </div>

              <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[10px]">Calidad de Datos</span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {aiPrediction.dataCompletenessScore !== undefined ? `${aiPrediction.dataCompletenessScore}/100` : 'N/D'}
                </span>
              </div>
            </div>

            {aiPrediction.missingDataReasons && aiPrediction.missingDataReasons.length > 0 && (
              <div className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded p-2">
                <strong>Datos faltantes:</strong> {aiPrediction.missingDataReasons.join(' · ')}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-200/60 dark:border-slate-800">
              <span>Sets Proyectados: <strong className="text-slate-900 dark:text-white">{aiPrediction.expectedSets}</strong></span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">Modelo Unificado · Datos Reales ESPN</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};