import React, { useState } from 'react';
import { ModelWeights } from '../types/tennis';
import {
  RotateCcw,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Cpu,
  Download,
  Upload,
  Cloud,
  CheckCircle2,
} from 'lucide-react';

interface SupervisedCalibrationBannerProps {
  weights: ModelWeights;
  onResetWeights: () => void;
  accuracyRate: number;
  totalHits: number;
  totalMisses: number;
  onUpdateLearningRate: (lr: number) => void;
  onExportJSON?: () => void;
  onOpenHistory?: () => void;
  onOpenCloudSync?: () => void;
  lastSyncedAt?: string | null;
}

export const SupervisedCalibrationBanner: React.FC<SupervisedCalibrationBannerProps> = ({
  weights,
  onResetWeights,
  accuracyRate,
  totalHits,
  totalMisses,
  onUpdateLearningRate,
  onExportJSON,
  onOpenHistory,
  onOpenCloudSync,
  lastSyncedAt,
}) => {
  const [expanded, setExpanded] = useState(false);

  const formattedSyncTime = React.useMemo(() => {
    if (!lastSyncedAt) return null;
    try {
      const d = new Date(lastSyncedAt);
      if (isNaN(d.getTime())) return null;
      return d.toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return null;
    }
  }, [lastSyncedAt]);

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-xs transition-all mb-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        {/* Left: Summary with mature quant styling */}
        <div className="flex items-center space-x-2 min-w-0 flex-wrap gap-y-1">
          <div className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
            <Cpu className="w-3.5 h-3.5" />
          </div>
          <span className="font-semibold text-slate-900 dark:text-slate-200 shrink-0 text-xs uppercase tracking-wider text-[11px]">
            Modelo Calibrado ({weights.iterationsCount} iteraciones)
          </span>

          {formattedSyncTime && (
            <span
              onClick={onOpenCloudSync}
              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono cursor-pointer hover:bg-emerald-500/20 transition"
              title="Guardado automático activo en Upstash Redis"
            >
              <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
              <span>Última act. Upstash: <strong>{formattedSyncTime}</strong></span>
            </span>
          )}

          <div className="hidden xl:flex items-center space-x-2 text-slate-500 dark:text-slate-400 font-mono text-[11px] truncate">
            <span>•</span>
            <span>H2H Superficie: <strong className="text-slate-800 dark:text-slate-200">{(weights.surfaceH2H * 100).toFixed(0)}%</strong></span>
            <span>•</span>
            <span>Fatiga: <strong className="text-slate-800 dark:text-slate-200">{(weights.fatigueRest * 100).toFixed(0)}%</strong></span>
            <span>•</span>
            <span>Resto/2º: <strong className="text-slate-800 dark:text-slate-200">{(weights.returnPressure * 100).toFixed(0)}%</strong></span>
            <span>•</span>
            <span>1er Saque: <strong className="text-slate-800 dark:text-slate-200">{(weights.serveMetrics * 100).toFixed(0)}%</strong></span>
            <span>•</span>
            <span>Superficie: <strong className="text-slate-800 dark:text-slate-200">{(weights.surfaceWinRate * 100).toFixed(0)}%</strong></span>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center space-x-1.5 self-end sm:self-auto flex-wrap">
          {onOpenCloudSync && (
            <button
              onClick={onOpenCloudSync}
              title="Sincronizar y respaldar calibración en Upstash Redis"
              className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center space-x-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition"
            >
              <Cloud className="w-3 h-3 text-emerald-500" />
              <span className="hidden xs:inline">Upstash</span>
            </button>
          )}

          {onExportJSON && (
            <button
              onClick={onExportJSON}
              title="Exportar archivo JSON con los pesos y el historial de calibración"
              className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center space-x-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition"
            >
              <Download className="w-3 h-3 text-emerald-500" />
              <span className="hidden xs:inline">Exportar JSON</span>
            </button>
          )}

          {onOpenHistory && (
            <button
              onClick={onOpenHistory}
              title="Importar historial de calibración JSON"
              className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center space-x-1 px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition"
            >
              <Upload className="w-3 h-3 text-emerald-500" />
              <span className="hidden xs:inline">Importar JSON</span>
            </button>
          )}

          {weights.iterationsCount > 0 && (
            <button
              onClick={onResetWeights}
              title="Restablecer pesos a valores base"
              className="text-[11px] text-slate-400 hover:text-rose-500 flex items-center space-x-1 px-1.5 py-0.5 rounded transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restablecer</span>
            </button>
          )}

          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center space-x-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>{expanded ? 'Ocultar Ponderación' : 'Ver Ponderación (10)'}</span>
            {expanded ? <ChevronUp className="w-3 h-3 ml-0.5" /> : <ChevronDown className="w-3 h-3 ml-0.5" />}
          </button>
        </div>
      </div>

      {/* Expanded weights matrix */}
      {expanded && (
        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-2.5">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Ponderación del vector de características supervisado en tiempo real. El modelo aprende y ajusta sus pesos de cada partido que predice en el circuito (no solo del Top 5), mientras que la selección Top 5 mantiene y registra siempre los 5 mejores pronósticos de mayor probabilidad.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-[11px]">
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">1. H2H Superficie</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.surfaceH2H * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">2. Fatiga / Carga</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.fatigueRest * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">3. Resto & 2º Saque</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.returnPressure * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">4. 1er Saque & Aces</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.serveMetrics * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">5. Eficacia Superficie</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.surfaceWinRate * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">6. Diferencial Ranking</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.ranking * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">7. Racha Reciente</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.recentForm * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">8. Zurdo vs Diestro</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.handMatchup * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">9. Velocidad (CPI)</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.courtPace * 100).toFixed(1)}%</strong>
            </div>
            <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <span className="text-slate-500 font-sans block text-[10px] uppercase">10. Puntos en Juego</span>
              <strong className="text-emerald-600 dark:text-emerald-400 text-xs">{(weights.tournamentStakes * 100).toFixed(1)}%</strong>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
