import React, { useRef, useState } from 'react';
import { FeedbackLogEntry, ModelWeights } from '../types/tennis';
import {
  X,
  History,
  CheckCircle2,
  XCircle,
  Cpu,
  Trash2,
  Download,
  Upload,
  AlertCircle,
  Cloud,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { exportCalibrationJSON, parseCalibrationJSON } from '../utils/calibrationBackup';
import { getSavedSyncKey } from '../services/cloudSyncService';

interface LearningHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  feedbackLogs: FeedbackLogEntry[];
  weights: ModelWeights;
  onClearHistory: () => void;
  onImportCalibration: (data: { weights: ModelWeights; logs: FeedbackLogEntry[] }) => void;
  onOpenCloudSync?: () => void;
}

export const LearningHistoryModal: React.FC<LearningHistoryModalProps> = ({
  isOpen,
  onClose,
  feedbackLogs,
  weights,
  onClearHistory,
  onImportCalibration,
  onOpenCloudSync,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showWeightsMatrix, setShowWeightsMatrix] = useState(true);
  const [logFilter, setLogFilter] = useState<'all' | 'top5'>('all');
  const savedEmail = getSavedSyncKey();

  if (!isOpen) return null;

  const total = feedbackLogs.length;
  const top5Logs = feedbackLogs.filter((l) => l.isTop5);
  const hits = feedbackLogs.filter((l) => l.outcome === 'hit').length;
  const misses = feedbackLogs.filter((l) => l.outcome === 'miss').length;
  const rate = total > 0 ? Math.round((hits / total) * 100) : 0;

  const displayedLogs = logFilter === 'top5' ? top5Logs : feedbackLogs;

  // Export JSON file
  const handleExportJSON = () => {
    exportCalibrationJSON(weights, feedbackLogs, rate);
    setImportStatus({
      type: 'success',
      message: 'Archivo de calibración exportado correctamente en formato JSON.',
    });
    setTimeout(() => setImportStatus(null), 4000);
  };

  // Import JSON file
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = (event.target?.result as string) || '';
      const result = parseCalibrationJSON(text);

      if (result.success && result.weights && result.logs) {
        onImportCalibration({
          weights: result.weights,
          logs: result.logs,
        });
        setImportStatus({
          type: 'success',
          message: `Calibración importada con éxito: ${result.logs.length} pronósticos e histórico de pesos cargados.`,
        });
        setTimeout(() => setImportStatus(null), 4500);
      } else {
        setImportStatus({
          type: 'error',
          message: result.error || 'El archivo seleccionado no contiene un formato de calibración compatible.',
        });
        setTimeout(() => setImportStatus(null), 6000);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-fade-in">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Hidden file input */}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".json,application/json"
          className="hidden"
        />

        {/* Header */}
        <div className="p-4 bg-slate-900 dark:bg-[#0b0f17] text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center space-x-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">
                Registro de Calibración & Diagnóstico
              </h3>
              <p className="text-[11px] text-slate-400">
                Auditoría del algoritmo supervisado: aprende de todo el circuito y registra los mejores en Top 5
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Export / Import Strip */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs">
          <span className="text-slate-500 dark:text-slate-400 text-[11px]">
            Copia de seguridad del modelo:
          </span>
          <div className="flex items-center space-x-2">
            {onOpenCloudSync && (
              <button
                onClick={() => {
                  onClose();
                  onOpenCloudSync();
                }}
                className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 transition font-medium text-[11px]"
                title="Sincronizar y guardar en la nube sin archivos"
              >
                <Cloud className="w-3 h-3 text-emerald-500" />
                <span>Nube</span>
              </button>
            )}
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition font-medium text-[11px]"
              title="Importar archivo JSON de calibración previa"
            >
              <Upload className="w-3 h-3 text-emerald-500" />
              <span>Importar JSON</span>
            </button>
            <button
              onClick={handleExportJSON}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition font-medium text-[11px]"
              title="Exportar archivo JSON con los pesos y el historial"
            >
              <Download className="w-3 h-3 text-emerald-500" />
              <span>Exportar JSON</span>
            </button>
          </div>
        </div>

        {/* Inline status feedback */}
        {importStatus && (
          <div
            className={`px-4 py-2 text-xs flex items-center space-x-2 border-b ${
              importStatus.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200 dark:border-rose-800'
            }`}
          >
            {importStatus.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span className="leading-tight">{importStatus.message}</span>
          </div>
        )}

        {/* Stats Strip */}
        <div className="grid grid-cols-4 divide-x divide-slate-100 dark:divide-slate-800 bg-slate-50 dark:bg-slate-900/60 p-2.5 border-b border-slate-200/80 dark:border-slate-800 text-center text-xs">
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">Tasa Acierto</span>
            <span className="text-base font-bold text-emerald-600 dark:text-emerald-400 font-mono">
              {total > 0 ? `${rate}%` : 'Sin evaluar'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">Aciertos</span>
            <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
              {hits}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">Fallos</span>
            <span className="text-base font-bold text-slate-900 dark:text-white font-mono">
              {misses}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px] uppercase font-semibold">Iteraciones</span>
            <span className="text-base font-bold text-indigo-500 font-mono">
              #{weights.iterationsCount || 0}
            </span>
          </div>
        </div>

        {/* Calibrated Model Weights Section */}
        <div className="px-3.5 sm:px-4 py-2.5 bg-slate-100/70 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />
              <span className="font-bold text-slate-800 dark:text-slate-200 text-[11px]">
                Ponderación Calibrada (Iteración #{weights.iterationsCount || 0})
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-mono">
                Mini-Batch: {weights.miniBatchCount || 0}/5
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                LR: {weights.learningRate || 0.008} • L2: 0.22
              </span>
              {savedEmail && (
                <span className="hidden sm:inline-block text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono">
                  {savedEmail}
                </span>
              )}
            </div>
            <button
              onClick={() => setShowWeightsMatrix(!showWeightsMatrix)}
              className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center space-x-1 font-semibold"
            >
              <span>{showWeightsMatrix ? 'Ocultar Ponderación' : 'Ver Ponderación'}</span>
              {showWeightsMatrix ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {showWeightsMatrix && (
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-5 gap-1.5 font-mono text-[10px] animate-in fade-in duration-200">
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Elo Superficie</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{((weights.surfaceElo ?? 0.14) * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">H2H Superficie</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.surfaceH2H * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Fatiga / Carga</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.fatigueRest * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Clutch Breaks</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{((weights.breakPointClutch ?? 0.10) * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Resto & 2º</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.returnPressure * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">1er Saque/Aces</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.serveMetrics * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">% Win Superficie</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.surfaceWinRate * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Ranking ATP/WTA</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.ranking * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Días Descanso</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{((weights.restDays ?? 0.05) * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Forma Reciente (10P)</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.recentForm * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Viento / Altitud</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{((weights.weatherSensitivity ?? 0.04) * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Zurdo vs Diestro</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.handMatchup * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Momentum en Vivo</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{((weights.liveMomentum ?? 0.03) * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Velocidad Pista CPI</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.courtPace * 100).toFixed(1)}%</strong>
              </div>
              <div className="p-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <span className="text-slate-500 font-sans block text-[9px] uppercase truncate">Puntos en Juego / Stakes</span>
                <strong className="text-emerald-600 dark:text-emerald-400 text-xs font-bold">{(weights.tournamentStakes * 100).toFixed(1)}%</strong>
              </div>
            </div>
          )}
        </div>

        {/* Filter Bar: All vs Top 5 */}
        {feedbackLogs.length > 0 && (
          <div className="px-3.5 py-2 bg-slate-100/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Filtrar Historial:
            </span>
            <div className="flex items-center space-x-1.5">
              <button
                type="button"
                onClick={() => setLogFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  logFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-emerald-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                Todos ({total})
              </button>
              <button
                type="button"
                onClick={() => setLogFilter('top5')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center space-x-1 ${
                  logFilter === 'top5'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span>Solo Top 5 ({top5Logs.length})</span>
              </button>
            </div>
          </div>
        )}

        {/* List */}
        <div className="p-3.5 sm:p-4 overflow-y-auto space-y-2.5 flex-1 text-xs">
          {displayedLogs.length === 0 ? (
            <div className="text-center py-10 text-slate-400 space-y-2">
              <Cpu className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-700" />
              <p className="font-medium text-slate-600 dark:text-slate-300">
                {logFilter === 'top5' ? 'Sin pronósticos validados del Top 5 aún.' : 'Sin pronósticos validados aún.'}
              </p>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                El modelo se recalibra automáticamente con todos los partidos del circuito y prioriza el Top 5.
              </p>
            </div>
          ) : (
            displayedLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-1.5 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {log.matchTitle}
                    </span>
                    {log.isTop5 ? (
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                        TOP 5
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                        ⚡ {log.circuit || 'Circuito'}
                      </span>
                    )}
                  </div>
                  {log.outcome === 'hit' ? (
                    <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Acertó ({log.confidence}%)
                    </span>
                  ) : log.outcome === 'miss' ? (
                    <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0">
                      <XCircle className="w-3 h-3 mr-1" />
                      Falló ({log.confidence}%)
                    </span>
                  ) : (
                    <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 shrink-0">
                      Retiro / Anulado
                    </span>
                  )}
                </div>

                <div className="text-[11px] text-slate-500">
                  Pronóstico: <strong className="text-slate-700 dark:text-slate-300">{log.predictedWinner}</strong> • Ganador real: <strong className="text-slate-700 dark:text-slate-300">{log.actualWinner}</strong>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111827] p-2 rounded border border-slate-100 dark:border-slate-800 leading-relaxed">
                  {log.notes}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-50 dark:bg-[#0b0f17] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          {feedbackLogs.length > 0 ? (
            <button
              onClick={onClearHistory}
              className="flex items-center space-x-1 text-xs text-rose-500 hover:text-rose-600 font-semibold transition px-2 py-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpiar Historial</span>
            </button>
          ) : <div />}

          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
