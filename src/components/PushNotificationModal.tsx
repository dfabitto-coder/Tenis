import React, { useState, useEffect } from 'react';
import { PushNotificationSettings } from '../types/tennis';
import {
  Bell,
  X,
  Volume2,
  VolumeX,
  CheckCircle,
  AlertTriangle,
  Smartphone,
  RefreshCw,
  Clock,
  Check,
  Play,
  Zap,
  HelpCircle,
  Send,
} from 'lucide-react';
import {
  triggerNotification,
  requestNotificationPermission,
  getExistingPushSubscription,
  subscribeDeviceToWebPush,
  sendDelayedBackgroundPushTest,
  triggerManualCronOddsCheck,
} from '../utils/notifications';
import { loadRiskProfileSettings } from '../services/oddsService';

interface PushNotificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: PushNotificationSettings;
  onUpdateSettings: (newSettings: PushNotificationSettings) => void;
}

export const PushNotificationModal: React.FC<PushNotificationModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
}) => {
  const [isSendingImmediate, setIsSendingImmediate] = useState(false);
  const [isSubscribingPush, setIsSubscribingPush] = useState(false);
  const [isTestingBgPush, setIsTestingBgPush] = useState(false);
  const [bgCountdown, setBgCountdown] = useState<number | null>(null);
  const [isRunningCron, setIsRunningCron] = useState(false);
  const [hasWebPushSub, setHasWebPushSub] = useState(false);
  const [showMobileGuide, setShowMobileGuide] = useState(false);
  const [notificationState, setNotificationState] = useState<{
    status: 'idle' | 'success' | 'blocked' | 'in-app';
    message: string;
  }>({ status: 'idle', message: '' });

  const [currentPermission, setCurrentPermission] = useState<string>('default');
  const activeRisk = loadRiskProfileSettings();

  useEffect(() => {
    if (isOpen && typeof window !== 'undefined') {
      if ('Notification' in window) {
        setCurrentPermission(Notification.permission);
      }
      getExistingPushSubscription().then((sub) => {
        setHasWebPushSub(Boolean(sub));
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleRequestPermission = async () => {
    setIsSubscribingPush(true);
    try {
      const subRes = await subscribeDeviceToWebPush({ sendWelcome: true });
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setCurrentPermission(Notification.permission);
      }
      if (subRes.success) {
        setHasWebPushSub(true);
        onUpdateSettings({ ...settings, enabled: true });
        setNotificationState({
          status: 'success',
          message: subRes.message,
        });
      } else {
        setNotificationState({
          status: 'blocked',
          message: subRes.message,
        });
      }
    } finally {
      setIsSubscribingPush(false);
    }
  };

  const handleDelayedBackgroundTest = async () => {
    setIsTestingBgPush(true);
    setBgCountdown(5);
    setNotificationState({
      status: 'in-app',
      message: '⏱️ ¡Sal de la app o bloquea la pantalla de tu celular AHORA! Recibirás la notificación de 🟢 APOSTAR en 5 segundos...',
    });

    let currentSeconds = 5;
    const interval = setInterval(() => {
      currentSeconds -= 1;
      if (currentSeconds <= 0) {
        clearInterval(interval);
        setBgCountdown(null);
        setIsTestingBgPush(false);
        setNotificationState({
          status: 'success',
          message: '✅ Notificación enviada al dispositivo. Si no la viste, revisa la barra superior de notificaciones.',
        });
      } else {
        setBgCountdown(currentSeconds);
      }
    }, 1000);

    try {
      const res = await sendDelayedBackgroundPushTest(5000);
      if (res.success) {
        setHasWebPushSub(true);
      } else {
        clearInterval(interval);
        setBgCountdown(null);
        setIsTestingBgPush(false);
        setNotificationState({
          status: 'blocked',
          message: res.message,
        });
      }
    } catch (err: any) {
      clearInterval(interval);
      setBgCountdown(null);
      setIsTestingBgPush(false);
      setNotificationState({
        status: 'blocked',
        message: err?.message || 'Error en la prueba de notificación.',
      });
    }
  };

  const handleManualCronCheck = async () => {
    setIsRunningCron(true);
    setNotificationState({
      status: 'in-app',
      message: '🔍 Evaluando partidos contra tu Perfil de Riesgo activo...',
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

  const handleImmediateApostarTest = async () => {
    setIsSendingImmediate(true);
    if (!settings.enabled) {
      onUpdateSettings({ ...settings, enabled: true });
    }

    const mode = isFavoritos ? '🛡️ Favoritos Seguros' : '⚡ Value Puro';
    const title = `🟢 APOSTAR: Carlos Alcaraz @1.85 (${mode})`;
    const body = `C. Alcaraz vs D. Medvedev • Ventaja: +7.2% en Pinnacle • Prob Modelo: 62% • Stake 1/4 Kelly: +2.3 u.`;

    try {
      const result = await triggerNotification(
        {
          title,
          body,
          icon: '/pwa-192x192.png',
          badge: '/favicon.ico',
        },
        { soundEnabled: settings.soundEnabled }
      );

      if (typeof window !== 'undefined' && 'Notification' in window) {
        setCurrentPermission(Notification.permission);
      }

      if (result.permission === 'denied') {
        setNotificationState({
          status: 'blocked',
          message:
            'Tu dispositivo o navegador bloqueó la notificación. Toca el candado 🔒 en la barra de tu navegador > "Permisos" > "Permitir notificaciones".',
        });
      } else if (result.success) {
        setNotificationState({
          status: 'success',
          message: '¡Notificación 🟢 APOSTAR emitida correctamente con sonido acústico y aviso en el dispositivo!',
        });
      } else {
        setNotificationState({
          status: 'in-app',
          message: 'Alerta de prueba emitida en la aplicación.',
        });
      }
    } finally {
      setIsSendingImmediate(false);
    }
  };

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
                Notificaciones Push 🟢 APOSTAR
              </h3>
              <p className="text-xs text-slate-400">
                Alertas automáticas en segundo plano (App Cerrada) para tu perfil de riesgo
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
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
                  Alertas Push Automáticas 🟢 APOSTAR
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${settings.enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                  {settings.enabled ? 'ACTIVADAS' : 'DESACTIVADAS'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Te avisa al celular cuando aparezca un partido en 🟢 APOSTAR según tu perfil activo.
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

          {/* TARJETA PRINCIPAL: WEB PUSH EN SEGUNDO PLANO (APP CERRADA) */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/90 via-slate-900 to-slate-950 text-white border border-emerald-500/40 space-y-3.5 shadow-md">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-bold text-[10px]">
                    <Zap className="w-3 h-3" /> PUSH EN SEGUNDO PLANO (PWA)
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono text-[10px]">
                    GITHUB + VERCEL
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed pt-0.5">
                  Filtro activo aplicado:{' '}
                  <strong className="text-emerald-400">
                    {isFavoritos
                      ? `🛡️ Favoritos Seguros (Prob ≥${displayMinProb}%, Cuota @${displayMinOdd}-@${displayMaxOdd}, Ventaja +${displayMinEdge}%)`
                      : `⚡ Value Puro (Ventaja ≥+${displayMinEdge}%, Cuota @${displayMinOdd}-@${displayMaxOdd})`}
                  </strong>
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold shrink-0 ${
                  hasWebPushSub && currentPermission === 'granted'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                }`}
              >
                {hasWebPushSub && currentPermission === 'granted' ? '● SUSCRITO' : '○ SIN SUSCRIBIR'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleRequestPermission}
                disabled={isSubscribingPush}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition active:scale-98 disabled:opacity-50"
              >
                {isSubscribingPush ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5" />
                )}
                <span>
                  {hasWebPushSub && currentPermission === 'granted'
                    ? 'Sincronizar Suscripción Push'
                    : '1. Activar Push en este Celular'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDelayedBackgroundTest}
                disabled={isTestingBgPush}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-xs transition active:scale-98 disabled:opacity-50"
              >
                {isTestingBgPush ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>¡Cierra la app! ({bgCountdown ?? 5}s)...</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5" />
                    <span>2. Probar con App Cerrada (5s)</span>
                  </>
                )}
              </button>
            </div>

            {/* Test inmediato en primer plano */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleImmediateApostarTest}
                disabled={isSendingImmediate}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] border border-slate-700 transition active:scale-98 disabled:opacity-50"
              >
                {isSendingImmediate ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>Probar Notificación 🟢 APOSTAR Ahora</span>
              </button>

              <button
                type="button"
                onClick={handleManualCronCheck}
                disabled={isRunningCron}
                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] border border-slate-700 transition active:scale-98 disabled:opacity-50"
              >
                {isRunningCron ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>Ejecutar /api/cron/check-odds</span>
              </button>
            </div>

            {/* Guía desplegable */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <span className="text-[10px] text-slate-400 font-mono">
                Cuota API: 500 req/mes protegidas
              </span>
              <button
                type="button"
                onClick={() => setShowMobileGuide(!showMobileGuide)}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showMobileGuide ? 'Ocultar guía' : '¿Cómo recibir con navegador cerrado?'}</span>
              </button>
            </div>

            {showMobileGuide && (
              <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 text-[11px] text-slate-300 space-y-2">
                <p className="font-bold text-emerald-400">📱 Guía paso a paso para recibir alertas con la app cerrada:</p>
                <p>
                  <strong>• En Android (Chrome):</strong> Pulsa el menú ⋮ arriba a la derecha &rarr;{' '}
                  <em>"Instalar aplicación"</em> o <em>"Agregar a la pantalla principal"</em>. Luego toca{' '}
                  <strong>"1. Activar Push en este Celular"</strong> y acepta el permiso.
                </p>
                <p>
                  <strong>• En iPhone / iPad (iOS 16.4+ en Safari):</strong> En Safari toca el botón{' '}
                  <strong>Compartir (cuadrado con flecha ↑)</strong> &rarr; <strong>"Agregar a inicio"</strong>. Abre la app desde el icono instalado en tu pantalla de inicio y pulsa{' '}
                  <strong>"1. Activar Push en este Celular"</strong>.
                </p>
                <p>
                  <strong>• Cómo probar con la app cerrada:</strong> Pulsa el botón azul{' '}
                  <strong>"2. Probar con App Cerrada (5s)"</strong> e inmediatamente sal a la pantalla principal o bloquea tu teléfono. En 5 segundos el servidor te enviará un Push real de un partido en 🟢 APOSTAR.
                </p>
              </div>
            )}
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

          {/* Toggle de Sonido y Vibración para alertas 🟢 APOSTAR */}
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
                  Emite sonido y vibración en tu celular al detectar un partido en 🟢 APOSTAR.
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
              Cero spam. Solo recibirás avisos cuando un partido cumpla el 100% de tus filtros.
            </p>
          </div>
          <button
            onClick={() => {
              if (typeof window !== 'undefined') {
                try {
                  localStorage.setItem('acepredict_push_settings_v3', JSON.stringify(settings));
                  localStorage.setItem('acepredict_push_settings', JSON.stringify(settings));
                } catch (e) {}
              }
              onUpdateSettings(settings);
              onClose();
            }}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 shadow-md transition active:scale-95 shrink-0"
          >
            Guardar y Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

