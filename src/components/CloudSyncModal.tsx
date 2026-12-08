import React, { useState, useEffect } from 'react';
import { ModelWeights, FeedbackLogEntry, PushNotificationSettings, ShadowBet } from '../types/tennis.js';
import { mergeShadowBets } from '../utils/betProfit.js';
import {
  connectAndSyncEmail,
  saveToCloud,
  loadFromCloud,
  getSavedSyncKey,
  getLastSyncedTime,
  clearSyncKey,
  saveSyncKey,
} from '../services/cloudSyncService.js';
import {
  X,
  Cloud,
  UploadCloud,
  DownloadCloud,
  CheckCircle2,
  AlertCircle,
  Mail,
  Zap,
  ShieldCheck,
  RefreshCw,
  LogOut,
  Database,
  Key,
  Server,
  ArrowRight,
} from 'lucide-react';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  shadowBets?: ShadowBet[];
  onRestoreFromCloud: (
    weights: ModelWeights,
    logs: FeedbackLogEntry[],
    matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
    pushSettings?: PushNotificationSettings,
    restoredSettings?: {
      bankroll?: number;
      riskSettings?: any;
      semaphoreThresholds?: any;
      oddsApiKey?: string;
      shadowBets?: ShadowBet[];
    }
  ) => void;
  showToast: (msg: string) => void;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  isOpen,
  onClose,
  weights,
  feedbackLogs,
  matchFeedbacks,
  pushSettings,
  shadowBets,
  onRestoreFromCloud,
  showToast,
}) => {
  const [email, setEmail] = useState<string>('');
  const [activeSyncEmail, setActiveSyncEmail] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [cloudPreview, setCloudPreview] = useState<{
    checked: boolean;
    hasData: boolean;
    iterationsCount?: number;
    totalLogs?: number;
    syncedAt?: string;
  } | null>(null);
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);

  // Upstash credentials state
  const [showUpstashConfig, setShowUpstashConfig] = useState(false);
  const [upstashUrl, setUpstashUrl] = useState('');
  const [upstashToken, setUpstashToken] = useState('');
  const [upstashStatus, setUpstashStatus] = useState<{ configured: boolean; url: string | null } | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);

  const parseJsonOrThrow = async (res: Response) => {
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text().catch(() => '');
      throw new Error(`Endpoint no disponible en producción (HTTP ${res.status}): ${text.slice(0, 120)}`);
    }
    return res.json();
  };

  const fetchUpstashStatus = async () => {
    try {
      const res = await fetch('/api/upstash/status').catch(() => null);
      if (res && res.ok) {
        const data = await parseJsonOrThrow(res);
        setUpstashStatus(data);
        if (data.url) setUpstashUrl(data.url);
      }
    } catch {}
  };

  const handleSaveUpstashCredentials = async () => {
    if (!upstashUrl || !upstashToken) {
      setStatusMessage({ type: 'error', text: 'Por favor ingresa la URL y el Token de tu base de datos Upstash Redis.' });
      return;
    }
    try {
      const res = await fetch('/api/upstash/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: upstashUrl.trim(), token: upstashToken.trim() }),
      });
      const data = await parseJsonOrThrow(res);
      if (data.success) {
        setUpstashStatus({ configured: true, url: upstashUrl.trim() });
        showToast('¡Credenciales de Upstash Redis guardadas!');
        setStatusMessage({ type: 'success', text: 'Conexión a Upstash Redis establecida correctamente.' });
        // Automatically migrate profiles
        handleMigrateAll();
      } else {
        setStatusMessage({ type: 'error', text: data.error || 'Error guardando credenciales de Upstash' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Error guardando en el servidor' });
    }
  };

  const handleMigrateAll = async () => {
    setIsMigrating(true);
    try {
      const res = await fetch('/api/upstash/migrate', { method: 'POST' });
      const data = await parseJsonOrThrow(res);
      if (data.success) {
        setStatusMessage({
          type: 'success',
          text: `¡Migración exitosa a Upstash! Se transfirieron ${data.totalMigrated} perfiles (${data.profiles.join(', ')}).`,
        });
        showToast('¡Perfiles migrados a Upstash con éxito!');
        if (email) checkCloudForEmail(email);
      } else {
        setStatusMessage({ type: 'error', text: data.message || data.error || 'Error al migrar datos a Upstash' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Error de migración: ${err.message}` });
    } finally {
      setIsMigrating(false);
    }
  };

  const checkCloudForEmail = async (candidateEmail: string) => {
    const clean = candidateEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@') || !clean.includes('.')) {
      setCloudPreview(null);
      return;
    }
    setIsCheckingCloud(true);
    try {
      const res = await loadFromCloud(clean);
      if (res.success && res.weights) {
        setCloudPreview({
          checked: true,
          hasData: true,
          iterationsCount: res.weights.iterationsCount || 0,
          totalLogs: res.feedbackLogs?.length || 0,
          syncedAt: res.syncedAt,
        });
      } else {
        setCloudPreview({
          checked: true,
          hasData: false,
        });
      }
    } catch (e: any) {
      setCloudPreview({
        checked: true,
        hasData: false,
      });
    } finally {
      setIsCheckingCloud(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const saved = getSavedSyncKey();
      if (saved) {
        setEmail(saved);
        setActiveSyncEmail(saved);
        checkCloudForEmail(saved);
      } else {
        setEmail('');
        setActiveSyncEmail('');
        setCloudPreview(null);
      }
      setLastSynced(getLastSyncedTime());
      setStatusMessage(null);
      fetchUpstashStatus();
    }
  }, [isOpen]);

  useEffect(() => {
    const handleSyncUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ syncedAt?: string }>;
      setLastSynced(custom.detail?.syncedAt || getLastSyncedTime());
    };
    window.addEventListener('upstash-sync-updated', handleSyncUpdated);
    return () => window.removeEventListener('upstash-sync-updated', handleSyncUpdated);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (email.includes('@')) {
        checkCloudForEmail(email);
      } else {
        setCloudPreview(null);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [email]);

  if (!isOpen) return null;

  // Single-click primary action: Connect and start full automatic sync with Upstash
  const handleStartSync = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatusMessage({
        type: 'error',
        text: 'Por favor ingresa un correo electrónico válido (ej: d.fabitto@gmail.com).',
      });
      return;
    }

    setIsProcessing(true);
    setStatusMessage(null);

    try {
      const result = await connectAndSyncEmail(
        cleanEmail,
        weights,
        feedbackLogs,
        matchFeedbacks,
        pushSettings
      );

      setActiveSyncEmail(cleanEmail);
      saveSyncKey(cleanEmail);
      setLastSynced(new Date().toISOString());

      if (result.action === 'restored' && result.weights) {
        onRestoreFromCloud(
          result.weights,
          result.feedbackLogs || [],
          result.matchFeedbacks,
          result.pushSettings,
          {
            bankroll: result.bankroll,
            riskSettings: result.riskSettings,
            semaphoreThresholds: result.semaphoreThresholds,
            oddsApiKey: result.oddsApiKey,
            shadowBets: mergeShadowBets(shadowBets, result.shadowBets),
          }
        );
        setStatusMessage({
          type: 'success',
          text: `¡Restaurado desde Upstash! Se recuperaron ${result.feedbackLogs?.length || 0} diagnósticos validados e iteración #${result.weights.iterationsCount || 0}.`,
        });
        showToast('¡Datos cargados con éxito desde Upstash Redis!');
      } else {
        // Guardado nuevo en Upstash
        await saveToCloud(cleanEmail, weights, feedbackLogs, matchFeedbacks, pushSettings, shadowBets);
        setStatusMessage({
          type: 'success',
          text: `¡Conectado con éxito a Upstash Redis! Tus datos se guardarán automáticamente con cada acierto o fallo.`,
        });
        showToast('Sincronización activa con Upstash');
      }

      checkCloudForEmail(cleanEmail);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: `Error de conexión: ${err.message || 'Verifica tu conexión a internet.'}`,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleForceDownload = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setStatusMessage({
        type: 'error',
        text: 'Ingresa el correo para buscar tu modelo en Upstash.',
      });
      return;
    }

    setIsDownloading(true);
    setStatusMessage(null);

    try {
      const res = await loadFromCloud(cleanEmail);
      if (res.success && res.weights) {
        onRestoreFromCloud(
          res.weights,
          res.feedbackLogs || [],
          res.matchFeedbacks,
          res.pushSettings,
          {
            bankroll: res.bankroll,
            riskSettings: res.riskSettings,
            semaphoreThresholds: res.semaphoreThresholds,
            oddsApiKey: res.oddsApiKey,
            shadowBets: mergeShadowBets(shadowBets, res.shadowBets),
          }
        );
        setActiveSyncEmail(cleanEmail);
        saveSyncKey(cleanEmail);
        setLastSynced(res.syncedAt || new Date().toISOString());
        setStatusMessage({
          type: 'success',
          text: `¡Carga completa! Se restauraron ${res.feedbackLogs?.length || 0} partidos validados e iteración #${res.weights.iterationsCount || 0} desde Upstash Redis.`,
        });
        showToast('Modelo restaurado desde Upstash Redis');
      } else {
        setStatusMessage({
          type: 'info',
          text: `No se encontraron datos previos en Upstash para ${cleanEmail}. Puedes guardar el modelo actual con el botón de abajo.`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: `Error al consultar Upstash: ${err.message}`,
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleForceUpload = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setStatusMessage({
        type: 'error',
        text: 'Ingresa un correo antes de subir a Upstash.',
      });
      return;
    }

    setIsUploading(true);
    setStatusMessage(null);

    try {
      const res = await saveToCloud(cleanEmail, weights, feedbackLogs, matchFeedbacks, pushSettings, shadowBets);
      setActiveSyncEmail(cleanEmail);
      saveSyncKey(cleanEmail);
      setLastSynced(res.syncedAt || new Date().toISOString());
      setStatusMessage({
        type: 'success',
        text: `¡Guardado en Upstash! ${feedbackLogs.length} diagnósticos e iteración #${weights.iterationsCount || 0} respaldados en Upstash Redis.`,
      });
      showToast('Copia guardada en Upstash Redis');
      checkCloudForEmail(cleanEmail);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: `Error al guardar en Upstash: ${err.message}`,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleDisconnect = () => {
    clearSyncKey();
    setActiveSyncEmail('');
    setEmail('');
    setCloudPreview(null);
    setStatusMessage({
      type: 'info',
      text: 'Se ha desvinculado el correo de este dispositivo. Tus datos en Upstash permanecen intactos.',
    });
    showToast('Correo desvinculado');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 text-white">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-bold text-sm sm:text-base leading-tight">
                  Sincronización en la Nube
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Upstash Redis
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Guarda tus aciertos, fallos y banca automáticamente con tu correo
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Active Auto-sync status badge */}
          {activeSyncEmail ? (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <div>
                  <span className="font-bold text-emerald-900 dark:text-emerald-300 block text-xs">
                    Sincronización Automática Activa con Upstash
                  </span>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400/80 font-mono">
                    {activeSyncEmail}
                  </span>
                </div>
              </div>
              <button
                onClick={handleDisconnect}
                className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center space-x-1 transition px-2 py-1 rounded-lg hover:bg-rose-500/10 cursor-pointer"
                title="Desconectar este correo"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Desvincular</span>
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-900 dark:text-blue-300 text-xs flex items-start space-x-2.5">
              <Zap className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <span>
                Ingresa tu correo para activar el guardado en la nube. Cada vez que toques
                <strong> «Acertó»</strong> o <strong>«Falló»</strong>, se guardará en Upstash al instante sin límites de cuota.
              </span>
            </div>
          )}

          {/* Status Message */}
          {statusMessage && (
            <div
              className={`p-3.5 rounded-2xl border flex items-start space-x-2.5 text-xs ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : statusMessage.type === 'info'
                  ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{statusMessage.text}</span>
            </div>
          )}

          {/* Email input & Primary Start Sync button */}
          <div className="space-y-3">
            <div>
              <label className="font-bold text-slate-900 dark:text-slate-100 text-xs block mb-1.5">
                Tu Correo Electrónico para la Nube
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ejemplo@correo.com"
                  className="w-full pl-10 pr-3.5 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-medium text-xs sm:text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-hidden transition"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-normal">
                Escribe tu correo para guardar o recuperar tu modelo calibrado, historial y banca en cualquier celular o PC.
              </p>
            </div>

            {/* Cloud Preview Banner when candidate email has cloud data in Upstash */}
            {cloudPreview?.hasData && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/70 to-slate-900 border border-emerald-500/40 text-white space-y-2.5 shadow-md animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-emerald-400 font-bold text-xs">
                    <Cloud className="w-4 h-4 text-emerald-400" />
                    <span>¡Cuenta encontrada en Upstash Redis!</span>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Iteración #{cloudPreview.iterationsCount || 0}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Tu nube para <strong className="text-white font-mono">{email.trim()}</strong> contiene <strong>{cloudPreview.totalLogs} diagnósticos</strong> verificados y tu matriz de calibración personalizada.
                </p>
                <button
                  type="button"
                  onClick={handleForceDownload}
                  disabled={isDownloading || isProcessing}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-bold text-xs flex items-center justify-center space-x-2 shadow-xs transition disabled:opacity-50 cursor-pointer"
                >
                  <DownloadCloud className={`w-4 h-4 ${isDownloading ? 'animate-bounce' : ''}`} />
                  <span>
                    {isDownloading
                      ? 'Descargando desde Upstash...'
                      : '📥 Restaurar Calibración en Este Dispositivo'}
                  </span>
                </button>
              </div>
            )}

            {isCheckingCloud && (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-[11px] flex items-center space-x-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                <span>Buscando historial y modelo en Upstash Redis...</span>
              </div>
            )}

            {/* PRIMARY ACTION BUTTON */}
            <button
              onClick={handleStartSync}
              disabled={isProcessing || isDownloading || isUploading}
              className="w-full flex items-center justify-center space-x-2 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-bold text-xs sm:text-sm shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Conectando con Upstash...</span>
                </>
              ) : (
                <>
                  <Cloud className="w-4 h-4" />
                  <span>
                    {activeSyncEmail === email.trim().toLowerCase()
                      ? 'Actualizar / Sincronizar Ahora'
                      : 'Iniciar Sincronización Automática'}
                  </span>
                </>
              )}
            </button>
          </div>

          {/* Quick manual actions */}
          {(email.includes('@') || activeSyncEmail) && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-2">
                Acciones Directas en Upstash:
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleForceDownload}
                  disabled={isDownloading || isProcessing}
                  className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-bold text-xs border border-blue-200 dark:border-blue-800 transition disabled:opacity-50 cursor-pointer"
                >
                  <DownloadCloud className={`w-3.5 h-3.5 ${isDownloading ? 'animate-bounce' : ''}`} />
                  <span>{isDownloading ? 'Descargando...' : 'Descargar de Upstash'}</span>
                </button>
                <button
                  onClick={handleForceUpload}
                  disabled={isUploading || isProcessing}
                  className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 transition disabled:opacity-50 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{isUploading ? 'Subiendo...' : 'Subir a Upstash'}</span>
                </button>
              </div>
            </div>
          )}

          {/* SECCIÓN AVANZADA: CONFIGURACIÓN UPSTASH REDIS & MIGRACIÓN */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-50/50 dark:bg-slate-950/40">
            <button
              type="button"
              onClick={() => setShowUpstashConfig(!showUpstashConfig)}
              className="w-full p-3.5 flex items-center justify-between text-left text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/40 transition cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <Server className="w-4 h-4 text-emerald-500" />
                <span>Configurar Credenciales de Upstash Redis</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold">
                {upstashStatus?.configured ? 'Conectado' : 'Configurar'}
              </span>
            </button>

            {showUpstashConfig && (
              <div className="p-3.5 pt-0 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Pega aquí la <strong>REST URL</strong> y el <strong>REST Token</strong> de tu base de datos Upstash (obtenidos en <span className="text-emerald-400 font-mono">console.upstash.com/redis</span>):
                </p>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">UPSTASH_REDIS_REST_URL:</label>
                  <input
                    type="text"
                    value={upstashUrl}
                    onChange={(e) => setUpstashUrl(e.target.value)}
                    placeholder="https://xxxx-xxxxx.upstash.io"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-[10px] focus:outline-hidden focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">UPSTASH_REDIS_REST_TOKEN:</label>
                  <input
                    type="password"
                    value={upstashToken}
                    onChange={(e) => setUpstashToken(e.target.value)}
                    placeholder="AXxxxxxxxxxxxxxxxxxxxxxxxxxxxxx="
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-[10px] focus:outline-hidden focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={handleSaveUpstashCredentials}
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition cursor-pointer"
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>Guardar y Conectar Upstash</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleMigrateAll}
                    disabled={isMigrating}
                    className="py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isMigrating ? 'animate-spin' : ''}`} />
                    <span>{isMigrating ? 'Migrando...' : 'Migrar Todos los Correos'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Last sync timestamp */}
          {lastSynced && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center text-[11px] text-emerald-800 dark:text-emerald-300 flex items-center justify-center space-x-1.5 font-mono">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>
                Última actualización en Upstash:{' '}
                <strong>
                  {new Date(lastSynced).toLocaleString('es-ES', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </strong>
              </span>
            </div>
          )}

          {/* Informative Security Banner */}
          <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-emerald-500/30 space-y-1.5 shadow-md">
            <div className="flex items-center space-x-2 text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
              <span className="font-bold text-xs uppercase tracking-wider">
                Base de Datos Upstash Redis (Ultra-rápida y Sin Límites)
              </span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Cada correo electrónico tiene su clave aislada en Upstash Redis. Tus diagnósticos, pesos calibrados, alertas de Telegram y saldo de banca se sincronizan al instante en la nube 24/7.
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition cursor-pointer"
          >
            Listo / Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
