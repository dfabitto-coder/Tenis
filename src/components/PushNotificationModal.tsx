import React, { useState } from 'react';
import { PushNotificationSettings } from '../types/tennis';
import {
  Bell,
  X,
  Volume2,
  VolumeX,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  Check,
  Play,
  Send,
  Clock,
} from 'lucide-react';
import { triggerManualCronOddsCheck } from '../utils/notifications';
import { loadRiskProfileSettings } from '../services/oddsService';
import {
  loadTelegramConfig,
  saveTelegramConfig,
  sendTelegramTestAlert,
  TelegramConfig,
} from '../services/telegramService';

interface PushNotificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PushNotificationSettings;
  onUpdateSettings: (newSettings: PushNotificationSettings) => void;
  showToast?: (msg: string) => void;
}

export const PushNotificationModal: React.FC<PushNotificationModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  showToast,
}) => {
  const [telegramConfig, setTelegramConfig] = useState<TelegramConfig>(() => loadTelegramConfig());
  const [isSendingTelegramTest, setIsSendingTelegramTest] = useState(false);
  const [showTelegramSettings, setShowTelegramSettings] = useState(false);
  const [isRunningCron, setIsRunningCron] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [notificationState, setNotificationState] = useState<{
    status: 'idle' | 'success' | 'blocked' | 'in-app';
    message: string;
  }>({ status: 'idle', message: '' });

  const activeRisk = loadRiskProfileSettings();

  const detectedTimeZone =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota'
      : 'America/Bogota';

  const currentFrequency = settings.checkFrequency || 3;
  const currentHours =
    settings.checkHours && settings.checkHours.length > 0
      ? settings.checkHours
      : ['10:00', '16:00', '22:00'];

  const defaultHoursForFrequency = (freq: number): string[] => {
    switch (freq) {
      case 1:
        return ['10:00'];
      case 2:
        return ['10:00', '18:00'];
      case 3:
        return ['10:00', '16:00', '22:00'];
      case 4:
        return ['08:00', '12:00', '16:00', '20:00'];
      case 5:
        return ['08:00', '11:00', '14:00', '17:00', '20:00'];
      default:
        return ['10:00', '16:00', '22:00'];
    }
  };

  const handleFrequencyChange = (freq: number) => {
    const newHours = defaultHoursForFrequency(freq);
    const nowMs = Date.now();
    onUpdateSettings({
      ...settings,
      enabled: true,
      checkFrequency: freq,
      checkHours: newHours,
      userTimeZone: detectedTimeZone,
      scheduleUpdatedAt: new Date(nowMs).toISOString(),
      clientUpdatedAtMs: nowMs,
      lastExecutedSlots: {},
    });
  };

  const handleHourChange = (index: number, newTime: string) => {
    const updated = [...currentHours];
    updated[index] = newTime;
    const nowMs = Date.now();
    onUpdateSettings({
      ...settings,
      enabled: true,
      checkHours: updated,
      userTimeZone: detectedTimeZone,
      scheduleUpdatedAt: new Date(nowMs).toISOString(),
      clientUpdatedAtMs: nowMs,
      lastExecutedSlots: {},
    });
  };

  if (!isOpen) return null;

  const handleSendTelegramTest = async () => {
    setIsSendingTelegramTest(true);
    setNotificationState({
      status: 'in-app',
      message: '🚀 Enviando alerta de prueba a tu bot de Telegram (@Pre_diction_bot)...',
    });
    try {
      const res = await sendTelegramTestAlert(telegramConfig);
      if (res.success) {
        setNotificationState({
          status: 'success',
          message: '✅ ¡Alerta 🟢 APOSTAR entregada a tu Telegram! Revisa la notificación en tu celular.',
        });
      } else {
        setNotificationState({
          status: 'blocked',
          message: `Error al enviar a Telegram: ${res.error}`,
        });
      }
    } catch (err: any) {
      setNotificationState({
        status: 'blocked',
        message: err?.message || 'Error de conexión con Telegram.',
      });
    } finally {
      setIsSendingTelegramTest(false);
    }
  };

  const handleManualCronCheck = async () => {
    setIsRunningCron(true);
    setNotificationState({
      status: 'in-app',
      message: '🔍 Evaluando partidos reales contra tu Perfil de Riesgo activo...',
    });
    try {
      const res = await triggerManualCronOddsCheck();
      setNotificationState({
        status: res.success ? 'success' : 'blocked',
        message: res.message,
      });
    } catch (err: any) {
      setNotificationState({
        status: 'blocked',
        message: err?.message || 'Error al evaluar partidos.',
      });
    } finally {
      setIsRunningCron(false);
    }
  };

  const isFavoritos = activeRisk?.activeMode === 'favoritos_seguros';
  const displayMinOdd = (
    isFavoritos
      ? Number(activeRisk?.favoritosSeguros?.minOdd ?? 1.3)
      : Number(activeRisk?.valuePuro?.minOdd ?? 1.01)
  ).toFixed(2);
  const displayMaxOdd = (
    isFavoritos
      ? Number(activeRisk?.favoritosSeguros?.maxOdd ?? 1.65)
      : Number(activeRisk?.valuePuro?.maxOdd ?? 15.0)
  ).toFixed(2);
  const displayMinEdge = isFavoritos
    ? Number(activeRisk?.favoritosSeguros?.minEdge ?? 1.0)
    : Number(activeRisk?.valuePuro?.minEdge ?? 4.2);
  const displayMinProb = Number(activeRisk?.favoritosSeguros?.minModelProb ?? 65);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-white">
                Notificaciones y Alertas 🟢 APOSTAR
              </h3>
              <p className="text-xs text-slate-400">
                Alertas automáticas vía Telegram para partidos que cumplen tu perfil de riesgo
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs text-slate-700 dark:text-slate-300">
          {/* Master Switch */}
          <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-emerald-500/30 flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="flex items-center space-x-2">
                <span className="font-bold text-white text-xs">
                  Alertas Automáticas 🟢 APOSTAR
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${settings.enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                  {settings.enabled ? 'ACTIVADAS' : 'DESACTIVADAS'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Te avisa inmediatamente a Telegram cuando aparezca un partido en 🟢 APOSTAR.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => onUpdateSettings({ ...settings, enabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-750 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          {/* TARJETA: BOT DE TELEGRAM */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-sky-950/90 via-slate-900 to-slate-950 text-white border border-sky-500/40 space-y-3.5 shadow-lg">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono font-bold text-[10px]">
                    <Send className="w-3 h-3" /> BOT DE TELEGRAM
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono text-[10px]">
                    ● ENTREGA 100% CON CELULAR BLOQUEADO
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed pt-0.5">
                  Bot vinculado: <strong className="text-sky-300 font-mono">@{telegramConfig.botUsername || 'Pre_diction_bot'}</strong> • Chat ID: <span className="font-mono text-emerald-400 font-bold">{telegramConfig.chatId}</span>
                </p>
                <p className="text-[10px] text-slate-400">
                  Filtro activo:{' '}
                  <strong className="text-emerald-400">
                    {isFavoritos
                      ? `🛡️ Favoritos Seguros (Prob ≥${displayMinProb}%, Cuota @${displayMinOdd}-@${displayMaxOdd}, Ventaja +${displayMinEdge}%)`
                      : `⚡ Value Puro (Ventaja ≥+${displayMinEdge}%, Cuota @${displayMinOdd}-@${displayMaxOdd})`}
                  </strong>
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold shrink-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                ● ACTIVO
              </span>
            </div>

            {/* Acciones principales */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleSendTelegramTest}
                disabled={isSendingTelegramTest}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs transition active:scale-98 shadow-md shadow-sky-500/20 disabled:opacity-50 cursor-pointer"
              >
                {isSendingTelegramTest ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>🚀 Probar Alerta en Telegram Ahora</span>
              </button>

              <button
                type="button"
                onClick={handleManualCronCheck}
                disabled={isRunningCron}
                className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition active:scale-98 shadow-md shadow-emerald-500/20 disabled:opacity-50 cursor-pointer"
              >
                {isRunningCron ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>🔍 Comprobar Partidos Reales Ahora</span>
              </button>
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-slate-800">
              <span className="text-[10px] text-slate-400">
                Evalúa cuotas en vivo y te notifica si hay 🟢 APOSTAR
              </span>
              <button
                type="button"
                onClick={() => setShowTelegramSettings(!showTelegramSettings)}
                className="text-[11px] text-slate-300 hover:text-white font-medium cursor-pointer transition"
              >
                {showTelegramSettings ? 'Ocultar ajustes' : '⚙️ Ver / Cambiar Token'}
              </button>
            </div>

            {showTelegramSettings && (
              <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 space-y-2 text-[11px] animate-in fade-in duration-150">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">Token del Bot (Telegram):</label>
                  <input
                    type="text"
                    value={telegramConfig.botToken}
                    onChange={(e) => {
                      const updated = { ...telegramConfig, botToken: e.target.value.trim() };
                      setTelegramConfig(updated);
                      saveTelegramConfig(updated);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-[10px] focus:outline-hidden focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">Chat ID de Telegram:</label>
                  <input
                    type="text"
                    value={telegramConfig.chatId}
                    onChange={(e) => {
                      const updated = { ...telegramConfig, chatId: e.target.value.trim() };
                      setTelegramConfig(updated);
                      saveTelegramConfig(updated);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-[10px] focus:outline-hidden focus:border-sky-500"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  Las alertas automáticas del cron programado viajarán directamente a este chat con sonido y vibración prioritarios.
                </p>
              </div>
            )}

            {/* UPSTASH QSTASH 24/7 BACKGROUND ALERTS */}
            <div className="p-3 rounded-xl bg-slate-950/70 border border-emerald-500/30 text-[11px] space-y-2">
              <div className="flex items-center justify-between text-emerald-400 font-bold text-xs">
                <span>⚡ Envíos 24/7 sin abrir la App ni la Web (Upstash QStash)</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">100% Automático</span>
              </div>
              <p className="text-[10px] text-slate-400 leading-normal">
                Para que Telegram te envíe alertas exactamente a tus horas elegidas sin tener el celular ni la página de Vercel abierta, usa <strong>Upstash QStash</strong> (gratuito con tu cuenta de Upstash):
              </p>
              <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between space-x-2">
                <code className="text-[10px] text-emerald-300 font-mono truncate select-all">
                  {typeof window !== 'undefined' ? `${window.location.origin}/api/cron/check-odds?automated=1` : '/api/cron/check-odds?automated=1'}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    const url = typeof window !== 'undefined' ? `${window.location.origin}/api/cron/check-odds?automated=1` : '';
                    if (url) {
                      navigator.clipboard?.writeText(url);
                      if (showToast) {
                        showToast('¡URL copiada al portapapeles!');
                      } else {
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 2500);
                      }
                    }
                  }}
                  className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold text-[10px] shrink-0 transition cursor-pointer"
                >
                  {copiedUrl ? '¡Copiada!' : 'Copiar URL'}
                </button>
              </div>
              <p className="text-[9px] text-slate-500">
                1. Ve a <a href="https://console.upstash.com/qstash/schedules" target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline">console.upstash.com/qstash</a> ➔ <strong>Create Schedule</strong>.
                <br />
                2. Pega la URL anterior y en Cron escribe <code>* * * * *</code> (cada minuto) o <code>*/5 * * * *</code>.
              </p>
            </div>
          </div>

          {/* NUEVA SECCIÓN: FRECUENCIA Y HORARIOS DE REVISIÓN AUTOMÁTICA */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 dark:text-white text-xs">
                    Programación de Revisiones Automáticas
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Define cuántas veces al día y a qué hora evaluar las cuotas en vivo
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                {currentFrequency} {currentFrequency === 1 ? 'vez/día' : 'veces/día'}
              </span>
            </div>

            {/* 1. Selector de Frecuencia */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                1. ¿Cuántas veces al día deseas que revise el mercado?
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 3, 4, 5].map((freq) => (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => handleFrequencyChange(freq)}
                    className={`py-2 px-1.5 rounded-xl text-center font-bold text-xs transition cursor-pointer border ${
                      currentFrequency === freq
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50'
                    }`}
                  >
                    <span>{freq} {freq === 1 ? 'vez' : 'veces'}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* 2. Selector de Horas Programadas */}
            <div className="space-y-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                2. ¿A qué hora(s) deseas ejecutar la búsqueda? ({detectedTimeZone})
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {Array.from({ length: currentFrequency }).map((_, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      Revisión #{idx + 1}:
                    </span>
                    <input
                      type="time"
                      value={currentHours[idx] || '10:00'}
                      onChange={(e) => handleHourChange(idx, e.target.value)}
                      className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 focus:outline-hidden focus:border-emerald-500 cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Resumen de cuota de API */}
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>
                📡 Consumo estimado: <strong className="text-slate-800 dark:text-slate-200">~{currentFrequency * 30} peticiones/mes</strong> • Sincronizado en la nube 24/7
              </span>
              <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                (Máx 500 permitidas)
              </span>
            </div>
          </div>

          {/* Feedback de estado */}
          {notificationState.status !== 'idle' && (
            <div
              className={`p-3.5 rounded-2xl border flex items-start space-x-2.5 text-xs ${
                notificationState.status === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : notificationState.status === 'blocked'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                  : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800'
              }`}
            >
              {notificationState.status === 'success' ? (
                <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{notificationState.message}</span>
            </div>
          )}

          {/* Toggle de Sonido y Vibración para alertas */}
          <label className="flex items-start justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 cursor-pointer hover:border-emerald-500/50 transition">
            <div className="flex items-center space-x-2.5">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400" />
              )}
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  Sonido Acústico y Vibración Háptica
                </span>
                <span className="text-[11px] text-slate-500">
                  Activa sonido y vibración en el dispositivo para las alertas.
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) =>
                onUpdateSettings({ ...settings, soundEnabled: e.target.checked })
              }
              className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
            />
          </label>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center space-x-1">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Exclusivo: Solo alertas 🟢 APOSTAR ({activeRisk?.activeMode === 'favoritos_seguros' ? 'Favoritos Seguros' : 'Value Puro'})</span>
            </span>
            <p className="text-[10px] text-slate-400">
              {currentFrequency} {currentFrequency === 1 ? 'revisión diaria programada' : 'revisiones diarias programadas'} ({currentHours.slice(0, currentFrequency).join(', ')}).
            </p>
          </div>
          <button
            onClick={() => {
              const nowMs = Date.now();
              const updatedSettings = {
                ...settings,
                enabled: true,
                checkFrequency: currentFrequency,
                checkHours: currentHours.slice(0, currentFrequency),
                userTimeZone: detectedTimeZone,
                scheduleUpdatedAt: new Date(nowMs).toISOString(),
                clientUpdatedAtMs: nowMs,
                lastExecutedSlots: {},
              };
              if (typeof window !== 'undefined') {
                try {
                  localStorage.setItem('acepredict_push_settings_v3', JSON.stringify(updatedSettings));
                  localStorage.setItem('acepredict_push_settings', JSON.stringify(updatedSettings));
                } catch (e) {}
              }
              onUpdateSettings(updatedSettings);
              onClose();
            }}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 shadow-md transition active:scale-95 shrink-0 cursor-pointer"
          >
            Guardar y Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
