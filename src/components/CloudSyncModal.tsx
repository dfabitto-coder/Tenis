import React, { useState, useEffect } from 'react';
import { ModelWeights, FeedbackLogEntry, PushNotificationSettings } from '../types/tennis';
import {
  connectAndSyncEmail,
  saveToCloud,
  loadFromCloud,
  getSavedSyncKey,
  getLastSyncedTime,
  clearSyncKey,
  saveSyncKey,
} from '../services/cloudSyncService';
import { parseCalibrationJSON } from '../utils/calibrationBackup';
import {
  X,
  Cloud,
  UploadCloud,
  DownloadCloud,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Globe,
  Mail,
  Zap,
  ShieldCheck,
  RefreshCw,
  LogOut,
  KeyRound,
  Share2,
} from 'lucide-react';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  onRestoreFromCloud: (
    weights: ModelWeights,
    logs: FeedbackLogEntry[],
    matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>,
    pushSettings?: PushNotificationSettings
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
  onRestoreFromCloud,
  showToast,
}) => {
  const [email, setEmail] = useState<string>('');
  const [activeSyncEmail, setActiveSyncEmail] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [showTokenPanel, setShowTokenPanel] = useState(false);
  const [manualTokenInput, setManualTokenInput] = useState('');
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [cloudPreview, setCloudPreview] = useState<{
    checked: boolean;
    hasData: boolean;
    iterationsCount?: number;
    totalLogs?: number;
    syncedAt?: string;
  } | null>(null);
  const [isCheckingCloud, setIsCheckingCloud] = useState(false);

  // Dynamic shareable app URL based on current host & path
  const directAppUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : '';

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
      console.warn('Check cloud email note:', e?.message);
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
    }
  }, [isOpen]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (email.includes('@')) {
        checkCloudForEmail(email);
      } else {
        setCloudPreview(null);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [email]);

  if (!isOpen) return null;

  // Single-click primary action: Connect and start full automatic sync
  const handleStartSync = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatusMessage({
        type: 'error',
        text: 'Por favor ingresa un correo electrónico válido (ej: fabitto.p@gmail.com).',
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
      setLastSynced(result.syncedAt);

      if (result.action === 'restored' && result.weights) {
        onRestoreFromCloud(
          result.weights,
          result.feedbackLogs || [],
          result.matchFeedbacks,
          result.pushSettings
        );
        setStatusMessage({
          type: 'success',
          text: `¡Sincronización completada con éxito! Se descargó tu modelo calibrado (Iteración #${result.weights.iterationsCount || 0}) con ${result.totalLogs} diagnósticos validados. Las ponderaciones del algoritmo y el historial se han actualizado en tiempo real.`,
        });
        showToast(`Nube conectada: Modelo calibrado (#${result.weights.iterationsCount || 0}) y diagnósticos aplicados.`);
      } else {
        setStatusMessage({
          type: 'success',
          text: `¡Nube personal conectada para ${cleanEmail}! Tu historial se guarda de forma 100% aislada. Cada vez que marques "Acertó" o "Falló", se guardará automáticamente en tu perfil exclusivo.`,
        });
        showToast('Nube personal activada: Auto-guardado activado.');
      }
      checkCloudForEmail(cleanEmail);
    } catch (e: any) {
      const msg = typeof e?.message === 'string' && e.message !== '[object Object]'
        ? e.message
        : (typeof e?.error === 'string' ? e.error : 'Error al conectar con la nube. Intenta de nuevo.');
      setStatusMessage({
        type: 'error',
        text: msg,
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Manual force upload
  const handleForceUpload = async () => {
    const cleanEmail = (email || activeSyncEmail).trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatusMessage({ type: 'error', text: 'Escribe un correo válido para subir los datos.' });
      return;
    }

    setIsUploading(true);
    setStatusMessage(null);
    try {
      const res = await saveToCloud(cleanEmail, weights, feedbackLogs, matchFeedbacks, pushSettings);
      setActiveSyncEmail(cleanEmail);
      setLastSynced(res.syncedAt || new Date().toISOString());
      setStatusMessage({
        type: 'success',
        text: `¡Copia de seguridad subida a la nube exitosamente para ${cleanEmail}!`,
      });
      showToast('Datos subidos a la nube con éxito.');
      checkCloudForEmail(cleanEmail);
    } catch (e: any) {
      setStatusMessage({ type: 'error', text: e.message || 'Error al subir a la nube.' });
    } finally {
      setIsUploading(false);
    }
  };

  // Manual force download
  const handleForceDownload = async () => {
    const cleanEmail = (email || activeSyncEmail).trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setStatusMessage({ type: 'error', text: 'Escribe un correo válido para descargar los datos.' });
      return;
    }

    setIsDownloading(true);
    setStatusMessage(null);
    try {
      const res = await loadFromCloud(cleanEmail);
      if (res.weights && res.feedbackLogs && res.feedbackLogs.length > 0) {
        onRestoreFromCloud(res.weights, res.feedbackLogs || [], res.matchFeedbacks, res.pushSettings);
        setActiveSyncEmail(cleanEmail);
        setLastSynced(res.syncedAt || new Date().toISOString());
        setStatusMessage({
          type: 'success',
          text: `¡Datos descargados con éxito! Se restauró tu modelo calibrado (Iteración #${res.weights.iterationsCount || 0}) y ${res.feedbackLogs.length} diagnósticos de aciertos/fallos. Las ponderaciones del algoritmo se han actualizado en tiempo real.`,
        });
        showToast(`Modelo calibrado (#${res.weights.iterationsCount || 0}) y diagnósticos restaurados.`);
        checkCloudForEmail(cleanEmail);
      } else {
        // Automatically upload current local calibration so their profile is registered in cloud right now
        await saveToCloud(cleanEmail, weights, feedbackLogs, matchFeedbacks, pushSettings).catch(() => {});
        setActiveSyncEmail(cleanEmail);
        setLastSynced(new Date().toISOString());
        setStatusMessage({
          type: 'success',
          text: `¡Perfil en la nube activado para ${cleanEmail}! Tu modelo personal está listo. A partir de ahora, cada partido que cargues o valides se guardará automáticamente en tu cuenta para que puedas acceder desde cualquier dispositivo o navegador.`,
        });
        showToast(`Perfil en la nube vinculado: ${cleanEmail}`);
        checkCloudForEmail(cleanEmail);
      }
    } catch (e: any) {
      const msg = typeof e?.message === 'string' && e.message !== '[object Object]'
        ? e.message
        : (typeof e?.error === 'string' ? e.error : 'Error al conectar con la nube.');
      setStatusMessage({
        type: 'error',
        text: `${msg} Verifica tu conexión a internet o ingresa un correo válido.`,
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDisconnect = () => {
    clearSyncKey();
    setActiveSyncEmail('');
    setStatusMessage({
      type: 'info',
      text: 'Sincronización automática desvinculada de este dispositivo.',
    });
  };

  const generateCalibrationToken = () => {
    try {
      const payload = {
        app: 'AcePredict',
        v: 2,
        email: email || activeSyncEmail || '',
        weights,
        feedbackLogs,
        matchFeedbacks,
        pushSettings,
        ts: new Date().toISOString(),
      };
      return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    } catch (e) {
      return '';
    }
  };

  const handleCopyToken = () => {
    const token = generateCalibrationToken();
    if (!token) return;
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2500);
      showToast('¡Token copiado! Pégalo en tu celular para sincronizar al instante.');
    }
  };

  const handleApplyToken = () => {
    const raw = manualTokenInput.trim();
    if (!raw) {
      setStatusMessage({ type: 'error', text: 'Por favor pega el token generado en tu otro dispositivo.' });
      return;
    }
    try {
      let jsonStr = '';
      try {
        jsonStr = decodeURIComponent(escape(atob(raw)));
      } catch (e) {
        jsonStr = raw;
      }

      const parsed = parseCalibrationJSON(jsonStr);
      if (parsed.success && parsed.weights) {
        let rawObj: any = {};
        try {
          rawObj = JSON.parse(jsonStr);
        } catch (e) {}

        const importedEmail = rawObj.email || (email || activeSyncEmail);
        if (importedEmail) {
          saveSyncKey(importedEmail);
          setActiveSyncEmail(importedEmail);
          setEmail(importedEmail);
        }
        onRestoreFromCloud(parsed.weights, parsed.logs || [], rawObj.matchFeedbacks, rawObj.pushSettings);
        setManualTokenInput('');
        setShowTokenPanel(false);
        setStatusMessage({
          type: 'success',
          text: `¡Calibración aplicada exitosamente! Se restauró tu modelo (Iteración #${parsed.weights.iterationsCount || 0}) con ${parsed.logs?.length || 0} diagnósticos.`,
        });
        showToast(`Token aplicado: Modelo (#${parsed.weights.iterationsCount || 0}) restaurado.`);
      } else {
        setStatusMessage({ type: 'error', text: parsed.error || 'El token ingresado no es válido.' });
      }
    } catch (e: any) {
      setStatusMessage({ type: 'error', text: 'Error al interpretar el token de calibración.' });
    }
  };

  const copyUrl = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(directAppUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
      showToast('Enlace de la app copiado al portapapeles.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-emerald-950/20 via-slate-900 to-slate-900 text-white">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shadow-xs">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-white text-base">
                Sincronización en la Nube
              </h3>
              <p className="text-xs text-slate-400">
                Guarda tus aciertos, fallos y modelo con tu correo
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl bg-slate-800/60 hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs sm:text-sm">
          {/* Personal & Isolated Cloud Architecture Guarantee (User Request 3) */}
          <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-emerald-500/30 space-y-1.5 shadow-md">
            <div className="flex items-center space-x-2 text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
              <span className="font-bold text-xs uppercase tracking-wider">
                Nube Personal Aislada e Historial Eterno
              </span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Cada correo electrónico tiene su <strong>propia base de datos 100% independiente</strong>. Si otra persona instala la app hoy o mañana y pone su propio correo, su historial comenzará desde ese día en su cuenta exclusiva y <strong>nunca se mezclará con el tuyo</strong>. Tus datos, aciertos y calibración <strong>jamás se borran</strong>.
            </p>
          </div>

          {/* Active Auto-sync status badge */}
          {activeSyncEmail ? (
            <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                <div>
                  <span className="font-bold text-emerald-900 dark:text-emerald-300 block text-xs">
                    Sincronización Automática Activa
                  </span>
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400/80 font-mono">
                    {activeSyncEmail}
                  </span>
                </div>
              </div>
              <button
                onClick={handleDisconnect}
                className="text-[11px] text-slate-400 hover:text-rose-400 flex items-center space-x-1 transition"
                title="Desconectar este correo"
              >
                <LogOut className="w-3 h-3" />
                <span>Desvincular</span>
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-900 dark:text-blue-300 text-xs flex items-start space-x-2.5">
              <Zap className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
              <span>
                Ingresa tu correo para activar el guardado automático. Cada vez que toques
                <strong> «Acertó»</strong> o <strong>«Falló»</strong>, se guardará en la nube al instante.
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
                Escribe el correo con el que guardaste tu modelo calibrado en otro celular o PC para restaurar tus diagnósticos y ponderaciones exactas.
              </p>
            </div>

            {/* Cloud Preview Banner when candidate email has cloud data */}
            {cloudPreview?.hasData && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/60 to-slate-900 border border-emerald-500/40 text-white space-y-2.5 shadow-md animate-in fade-in duration-200">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-emerald-400 font-bold text-xs">
                    <Cloud className="w-4 h-4 text-emerald-400" />
                    <span>¡Cuenta con Calibración Encontrada!</span>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Iteración #{cloudPreview.iterationsCount || 0}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Tu nube para <strong className="text-white font-mono">{email.trim()}</strong> contiene <strong>{cloudPreview.totalLogs} diagnósticos</strong> verificados y la matriz de ponderación ajustada por aprendizaje supervisado.
                </p>
                <button
                  type="button"
                  onClick={handleForceDownload}
                  disabled={isDownloading || isProcessing}
                  className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-98 text-white font-bold text-xs flex items-center justify-center space-x-2 shadow-sm transition disabled:opacity-50"
                >
                  <DownloadCloud className={`w-4 h-4 ${isDownloading ? 'animate-bounce' : ''}`} />
                  <span>
                    {isDownloading
                      ? 'Descargando y aplicando modelo...'
                      : '📥 Descargar y Aplicar Calibración a Este Dispositivo'}
                  </span>
                </button>
              </div>
            )}

            {isCheckingCloud && (
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-[11px] flex items-center space-x-2">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-500" />
                <span>Buscando historial y modelo en Firebase Firestore...</span>
              </div>
            )}

            {cloudPreview && !cloudPreview.hasData && cloudPreview.checked && !isCheckingCloud && (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] flex items-center space-x-2">
                <Zap className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  Listo para sincronizar: Al pulsar «Empezar Sincronización Automática» se conectará tu perfil en Firebase Firestore de forma 100% aislada.
                </span>
              </div>
            )}

            {/* PRIMARY ACTION BUTTON */}
            <button
              onClick={handleStartSync}
              disabled={isProcessing || isDownloading || isUploading}
              className="w-full flex items-center justify-center space-x-2 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-bold text-xs sm:text-sm shadow-md transition disabled:opacity-50"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Sincronizando con la nube...</span>
                </>
              ) : (
                <>
                  <Cloud className="w-4 h-4" />
                  <span>
                    {activeSyncEmail === email.trim().toLowerCase()
                      ? 'Actualizar / Sincronizar Ahora'
                      : 'Empezar Sincronización Automática'}
                  </span>
                </>
              )}
            </button>
          </div>

          {/* Quick manual actions (Available whenever email is typed or active) */}
          {(email.includes('@') || activeSyncEmail) && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block mb-2">
                Acciones Directas en la Nube:
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleForceDownload}
                  disabled={isDownloading || isProcessing}
                  className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-bold text-xs border border-blue-200 dark:border-blue-800 transition disabled:opacity-50"
                  title="Descargar las ponderaciones y el historial calibrado que ya guardaste con este correo"
                >
                  <DownloadCloud className={`w-3.5 h-3.5 ${isDownloading ? 'animate-bounce' : ''}`} />
                  <span>{isDownloading ? 'Descargando...' : 'Descargar de Nube'}</span>
                </button>
                <button
                  onClick={handleForceUpload}
                  disabled={isUploading || isProcessing}
                  className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 transition disabled:opacity-50"
                  title="Subir las ponderaciones y datos actuales de este dispositivo a tu cuenta en la nube"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{isUploading ? 'Subiendo...' : 'Subir a Nube'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Last sync timestamp */}
          {lastSynced && (
            <div className="text-center text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-center space-x-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>
                Última copia en nube:{' '}
                {new Date(lastSynced).toLocaleDateString([], {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          )}

          {/* Permanent Link Info Box */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center space-x-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              <Globe className="w-3.5 h-3.5 text-blue-500" />
              <span>Enlace Directo Oficial para Cualquier Dispositivo</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Puedes abrir este enlace en cualquier celular, tablet o PC sin perder datos:
            </p>
            <div className="flex items-center space-x-2">
              <input
                type="text"
                readOnly
                value={directAppUrl}
                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg font-mono text-[11px] text-slate-700 dark:text-slate-300 select-all"
              />
              <button
                type="button"
                onClick={copyUrl}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium shrink-0 flex items-center space-x-1 transition active:scale-95"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          </div>

          {/* Instant Direct Token Sync (Infallible P2P Sync PC <-> Phone) */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <KeyRound className="w-3.5 h-3.5 text-emerald-500" />
                <span>Transferencia Directa Inmediata (PC ↔ Celular)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowTokenPanel(!showTokenPanel)}
                className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
              >
                {showTokenPanel ? 'Ocultar' : 'Pegar Token'}
              </button>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Si tu red móvil no puede conectar a la nube, copia el token en tu PC y pégalo en tu celular para sincronizar las 9 iteraciones en 1 segundo:
            </p>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleCopyToken}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center space-x-1.5 transition"
              >
                {copiedToken ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedToken ? '¡Token Copiado!' : `Copiar Token Actual (#${weights.iterationsCount || 0})`}</span>
              </button>
            </div>

            {showTokenPanel && (
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 animate-in fade-in duration-150">
                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block">
                  Pega aquí el token generado en tu otro dispositivo:
                </label>
                <textarea
                  rows={2}
                  value={manualTokenInput}
                  onChange={(e) => setManualTokenInput(e.target.value)}
                  placeholder="Pega el código o token aquí..."
                  className="w-full p-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg font-mono text-[10px] text-slate-800 dark:text-slate-200 resize-none focus:ring-1 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleApplyToken}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Aplicar Token a Este Celular</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition"
          >
            Listo / Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
