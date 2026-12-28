import React, { useMemo } from 'react';
import { X, TrendingUp, TrendingDown, Target, Wallet } from 'lucide-react';
import { ShadowBet } from '../types/tennis.js';
import { computeShadowMetrics } from '../utils/betProfit.js';

export function ShadowDashboard({ isOpen, onClose, shadowBets }: { isOpen: boolean, onClose: () => void, shadowBets: ShadowBet[] }) {
  const stats = useMemo(() => computeShadowMetrics(shadowBets, 1000), [shadowBets]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white dark:bg-[#111827] w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header del modal */}
        <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center space-x-2">
            <Target className="w-5 h-5 text-indigo-500" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Panel de Rendimiento (Modo Sombra)</h2>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition">
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-4 overflow-y-auto flex-1">
          <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
            <div className="font-bold">Modo Sombra Obligatorio · Validación sin dinero real</div>
            <div className="text-[11px] mt-0.5 text-amber-800/90 dark:text-amber-300/90">
              Evidencia acumulada: <strong>{stats.won + stats.lost} / 50</strong> apuestas liquidadas. No activar apuestas con dinero real hasta validar ROI positivo sostenido en muestra suficiente.
            </div>
          </div>

          {/* Tarjetas de Estadísticas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-1 text-slate-500 mb-1">
                <Wallet className="w-3 h-3" /> <span className="text-[10px] font-bold uppercase">Banca</span>
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">{stats.currentBankroll.toFixed(1)} <span className="text-xs font-normal text-slate-500">u.</span></div>
            </div>
            
            <div className={`p-3 rounded-xl border ${stats.totalProfit >= 0 ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800' : 'bg-rose-50 border-rose-200 dark:bg-rose-950/30 dark:border-rose-800'}`}>
              <div className={`flex items-center space-x-1 mb-1 ${stats.totalProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {stats.totalProfit >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />} 
                <span className="text-[10px] font-bold uppercase">ROI</span>
              </div>
              <div className={`text-xl font-black ${stats.totalProfit >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                {stats.totalProfit >= 0 ? '+' : ''}{stats.roi.toFixed(2)}%
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-1 text-slate-500 mb-1">
                <span className="text-[10px] font-bold uppercase">Acierto</span>
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">{stats.winRate.toFixed(1)}%</div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-1 text-slate-500 mb-1">
                <span className="text-[10px] font-bold uppercase">Apuestas</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                <span className="text-emerald-500">{stats.won}G</span> - <span className="text-rose-500">{stats.lost}P</span> - <span className="text-slate-400">{stats.pending}Pend</span>
              </div>
            </div>
          </div>

          {/* Métricas de Calibración y Brier Score en Vivo (fuera de muestra) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
              <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                Brier Score en Vivo (menor es mejor)
              </div>
              <div className="space-y-1 font-mono">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Modelo ({stats.modelBrierCount} liq.):</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {stats.modelBrier !== null ? stats.modelBrier.toFixed(4) : 'N/D'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Pinnacle real ({stats.pinnacleSampleCount} liq.):</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {stats.pinnacleBrier !== null ? stats.pinnacleBrier.toFixed(4) : 'N/D'}
                  </span>
                </div>
                {stats.pinnacleBrier !== null && stats.modelBrierOnPinnacleSample !== null && (
                  <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">Modelo en misma muestra:</span>
                    <span className={`font-bold ${stats.modelBrierOnPinnacleSample < stats.pinnacleBrier ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {stats.modelBrierOnPinnacleSample.toFixed(4)} ({stats.modelBrierOnPinnacleSample < stats.pinnacleBrier ? 'mejor' : 'peor'})
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[11px] text-slate-500 pt-0.5">
                  <span>Mercado 1/cuota ({stats.marketSampleCount} liq.):</span>
                  <span>{stats.marketBrier !== null ? stats.marketBrier.toFixed(4) : 'N/D'}</span>
                </div>
                <div className="flex justify-between text-[11px] pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-slate-600 dark:text-slate-400">CLV vs cierre ({stats.clvSampleCount}):</span>
                  <span className={`font-bold ${
                    stats.avgClvPercent === null
                      ? 'text-slate-400'
                      : stats.avgClvPercent > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}>
                    {stats.avgClvPercent !== null
                      ? `${stats.avgClvPercent > 0 ? '+' : ''}${stats.avgClvPercent.toFixed(2)}%`
                      : 'N/D'}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 font-sans">
                  Histórico ATP 2022–2023 (5.335 p.): Brier <strong>0.2146</strong> vs Pinnacle <strong>0.2019</strong> (<span className="text-rose-600 dark:text-rose-400 font-semibold">peor</span> · ROI +0.2%).
                </div>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
              <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                Calibración por Tramos (Picks Liquidados)
              </div>
              <div className="space-y-1 font-mono text-[11px]">
                <div className="grid grid-cols-4 text-[10px] text-slate-400 font-sans font-semibold pb-0.5 border-b border-slate-200 dark:border-slate-800">
                  <span>Tramo</span>
                  <span className="text-right">n</span>
                  <span className="text-right">Pred.</span>
                  <span className="text-right">Real</span>
                </div>
                {stats.calibrationBins.map((bin) => (
                  <div key={bin.label} className="grid grid-cols-4 items-center">
                    <span className="text-slate-600 dark:text-slate-400">{bin.label}</span>
                    <span className="text-right text-slate-500">{bin.count}</span>
                    <span className="text-right text-slate-700 dark:text-slate-300">
                      {bin.count > 0 ? `${bin.avgPredicted.toFixed(1)}%` : '-'}
                    </span>
                    <span className={`text-right font-bold ${
                      bin.count === 0
                        ? 'text-slate-400'
                        : Math.abs(bin.gap) <= 5
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}>
                      {bin.count > 0 ? `${bin.actualWinRate.toFixed(1)}%` : '-'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Lista de Apuestas */}
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 mb-2">Historial de Apuestas Simuladas</h3>
          {shadowBets.length === 0 ? (
            <p className="text-center text-sm text-slate-500 py-6">Aún no hay apuestas en el Modo Sombra. El bot las registrará automáticamente cuando envíe alertas nuevas.</p>
          ) : (
            <div className="space-y-2">
              {[...shadowBets].reverse().map((bet: ShadowBet, i: number) => (
                <div key={i} className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs shadow-sm">
                  <div>
                    <div className="font-bold text-slate-800 dark:text-slate-200">{bet.playerName} <span className="text-slate-400 font-normal">vs {bet.opponentName}</span></div>
                    <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                      <span>{new Date(bet.date).toLocaleString()}</span>
                      {typeof bet.modelProb === 'number' && (
                        <span className="font-mono text-indigo-600 dark:text-indigo-400">
                          Modelo: {bet.modelProb.toFixed(1)}%
                        </span>
                      )}
                      {bet.hasPinnacleBenchmark && typeof bet.pinnacleFairProb === 'number' && (
                        <span className="font-mono text-emerald-600 dark:text-emerald-400">
                          Pinnacle: {bet.pinnacleFairProb.toFixed(1)}%
                        </span>
                      )}
                      {typeof bet.clvPercent === 'number' && Number.isFinite(bet.clvPercent) && (
                        <span className={`font-mono font-semibold ${bet.clvPercent > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          CLV: {bet.clvPercent > 0 ? '+' : ''}{bet.clvPercent.toFixed(1)}%
                        </span>
                      )}
                      {bet.dataQuality && (
                        <span className="uppercase text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {bet.dataQuality}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center space-x-4 mt-2 sm:mt-0">
                    <div className="text-right">
                      <div className="font-mono font-bold text-slate-700 dark:text-slate-300">@{bet.odd.toFixed(2)}</div>
                      <div className="text-[10px] text-slate-500">{bet.kellyUnits} u.</div>
                    </div>
                    <div className={`px-2 py-1 rounded-md font-bold min-w-[60px] text-center ${
                      bet.status === 'won' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300' : 
                      bet.status === 'lost' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300' : 
                      bet.status === 'void' ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400' :
                      'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300'
                    }`}>
                      {bet.status === 'won' ? 'GANÓ' : bet.status === 'lost' ? 'PERDIÓ' : bet.status === 'void' ? 'ANULADO' : 'PENDIENTE'}
                    </div>
                    <div className={`w-12 text-right font-mono font-bold ${bet.profit > 0 ? 'text-emerald-500' : bet.profit < 0 ? 'text-rose-500' : 'text-slate-400'}`}>
                      {bet.status === 'won' ? '+' : ''}{bet.profit !== 0 ? bet.profit.toFixed(1) : '-'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}