import React, { useState, useEffect } from 'react';
import { PushNotificationSettings } from '../types/tennis';
import {
  Bell,
  X,
  Volume2,
  VolumeX,
  Send,
  CheckCircle,
  AlertTriangle,
  Smartphone,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Clock,
  Sliders,
  Check,
  Play,
  Award,
  Cloud,
  Flame,
  Radio,
  Activity,
  Zap,
  HelpCircle,
} from 'lucide-react';
import {
  triggerNotification,
  requestNotificationPermission,
  isNotificationSupported,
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
  const [isSending, setIsSending] = useState(false);
  const [isSubscribingPush, setIsSubscribingPush] = useState(false);
  const [isTestingBgPush, setIsTestingBgPush] = useState(false);
  const [bgCountdown, setBgCountdown] = useState<number | null>(null);
  const [isRunningCron, setIsRunningCron] = useState(false);
  const [hasWebPushSub, setHasWebPushSub] = useState(false);
  const [showMobileGuide, setShowMobileGuide] = useState(false);
  const [testType, setTestType] = useState<'finish' | 'start' | 'cancel' | 'high_conf' | 'injury' | 'live'>('finish');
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
      message: '⏱️ ¡Sal de la app o bloquea la pantalla de tu celular AHORA! El servidor enviará un Web Push real en 5 segundos...',
    });

    const interval = setInterval(() => {
      setBgCountdown((prev) => (prev && prev > 1 ? prev - 1 : prev));
    }, 1000);

    try {
      const res = await sendDelayedBackgroundPushTest(5000);
      clearInterval(interval);
      setBgCountdown(null);
      if (res.success) {
        setHasWebPushSub(true);
        setNotificationState({
          status: 'success',
          message: `✅ ${res.message}`,
        });
      } else {
        setNotificationState({
          status: 'blocked',
          message: res.message,
        });
      }
    } finally {
      clearInterval(interval);
      setBgCountdown(null);
      setIsTestingBgPush(false);
    }
  };

  const handleManualCronCheck = async () => {
    setIsRunningCron(true);
    setNotificationState({
      status: 'in-app',
      message: '🔍 Ejecutando /api/cron/check-odds y comparando partidos con tu Perfil de Riesgo activo...',
    });
    try {
      const res = await triggerManualCronOddsCheck();
      setNotificationState({
        status: res.success ? 'success' : 'blocked',
        message: res.message,
      });
    } finally {
      setIsRunningCron(false);
    }
  };

  const handleSendTestNotification = async (type = testType) => {
    setIsSending(true);
    setNotificationState({ status: 'idle', message: '' });

    // Make sure notifications master switch is ON
    if (!settings.enabled) {
      onUpdateSettings({ ...settings, enabled: true });
    }

    let title = '🎾 Tenis: ¡Pronóstico Confirmado!';
    let body = 'Jannik Sinner vs Daniil Medvedev: 81.4% de probabilidad calculada para Sinner.';

    if (type === 'start') {
      title = '⏰ Partido Iniciando • Shanghai Masters';
      body = `Carlos Alcaraz vs Alexander Zverev comienza en ${settings.advanceMinutes === 0 ? 'breves instantes' : `${settings.advanceMinutes || 15} minutos`} en Pista Central.`;
    } else if (type === 'live') {
      title = '🔴 ¡En Directo! Primer Servicio En Juego';
      body = 'Aryna Sabalenka vs Zheng Qinwen arrancó. Primer juego en marcha con seguimiento en vivo.';
    } else if (type === 'finish') {
      title = '🏆 Partido Finalizado: ¡PRONÓSTICO ACERTADO!';
      body = 'Jannik Sinner venció a D. Medvedev (6-4, 6-3). Modelo calibrado automáticamente en la nube (+Refuerzo Elo).';
    } else if (type === 'cancel') {
      title = '⚠️ Partido Anulado / Retiro por Lesión';
      body = 'Novak Djokovic vs H. Rune: Retiro físico en el 2º set. Calificación registrada como empate/void sin penalización.';
    } else if (type === 'high_conf') {
      title = `🔥 Oportunidad Alta Confianza (>${settings.confidenceThreshold || 70}%)`;
      body = `Carlos Alcaraz (${settings.confidenceThreshold ? Math.max(78, settings.confidenceThreshold + 4) : 82}% win prob). Factores favorables en pista rápida.`;
    } else if (type === 'injury') {
      title = '🚨 Alerta Médica Detectada en Internet';
      body = 'Reporte médico verificado: Molestia en tobillo derecho para Daniil Medvedev. Predicción ajustada a la baja.';
    }

    try {
      const result = await triggerNotification(
        {
          title,
          body,
          icon: '/pwa-icon.svg',
          badge: '/pwa-icon.svg',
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
      } else if (result.success && result.method === 'service-worker') {
        setNotificationState({
          status: 'success',
          message:
            '¡Notificación recibida en tu celular vía Service Worker! Mira la barra de estado superior de tu teléfono.',
        });
      } else if (result.success) {
        setNotificationState({
          status: 'success',
          message:
            '¡Notificación emitida correctamente con sonido acústico, pantalla y barra de notificaciones!',
        });
      } else {
        setNotificationState({
          status: 'in-app',
          message:
            'Alerta en pantalla y sonido emitidos. Pulsa el botón "Permitir" arriba para recibirla en la barra de estado de tu teléfono.',
        });
      }
    } catch (e: any) {
      setNotificationState({
        status: 'in-app',
        message: 'Alerta de prueba completada en la aplicación.',
      });
    } finally {
      setIsSending(false);
    }
  };

  const confidencePresets = [50, 55, 60, 65, 70, 75, 80, 85];
  const advancePresets = [
    { label: 'Al iniciar (0m)', val: 0 },
    { label: '5 min antes', val: 5 },
    { label: '10 min antes', val: 10 },
    { label: '15 min antes', val: 15 },
    { label: '30 min antes', val: 30 },
    { label: '60 min (1h)', val: 60 },
    { label: '120 min (2h)', val: 120 },
  ];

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
                Notificaciones Push PWA & Cron 🟢 APOSTAR
              </h3>
              <p className="text-xs text-slate-400">
                Alertas en segundo plano (App Cerrada) 3 veces al día y avisos en vivo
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
                  Alertas Push Automáticas en Vivo
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-bold ${settings.enabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                  {settings.enabled ? 'ACTIVADAS' : 'DESACTIVADAS'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Envía alertas automáticas a tu móvil cuando aparezca un partido 🟢 APOSTAR.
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

          {/* NUEVO: WEB PUSH EN SEGUNDO PLANO + VERCEL CRON 3X/DÍA */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-950/90 via-slate-900 to-slate-950 text-white border border-emerald-500/40 space-y-3 shadow-md">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono font-bold text-[10px]">
                    <Zap className="w-3 h-3" /> WEB PUSH PWA (APP CERRADA)
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono text-[10px]">
                    CRON: 10:00, 16:00 y 22:00
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Perfil activo sincronizado:{' '}
                  <strong className="text-emerald-400">
                    {activeRisk.activeMode === 'favoritos_seguros'
                      ? `🛡️ Favoritos Seguros (Prob ≥${activeRisk.favoritosSeguros.minModelProb}%, Cuota ${activeRisk.favoritosSeguros.minOdd}-${activeRisk.favoritosSeguros.maxOdd}, Edge +${activeRisk.favoritosSeguros.minEdge}%)`
                      : `⚡ Value Puro (Edge ≥+${activeRisk.valuePuro.minEdge}%, Cuota ${activeRisk.valuePuro.minOdd}-${activeRisk.valuePuro.maxOdd})`}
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

            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <button
                type="button"
                onClick={handleManualCronCheck}
                disabled={isRunningCron}
                className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 transition"
              >
                {isRunningCron ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Ejecutar /api/cron/check-odds ahora mismo</span>
              </button>

              <button
                type="button"
                onClick={() => setShowMobileGuide(!showMobileGuide)}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{showMobileGuide ? 'Ocultar guía móvil' : '¿Cómo activar en Android / iPhone?'}</span>
              </button>
            </div>

            {showMobileGuide && (
              <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 text-[11px] text-slate-300 space-y-2">
                <p className="font-bold text-emerald-400">📱 Guía rápida para recibir alertas con el navegador cerrado:</p>
                <p>
                  <strong>• En Android (Chrome):</strong> Pulsa el menú ⋮ arriba a la derecha &rarr;{' '}
                  <em>"Instalar aplicación"</em> o <em>"Agregar a la pantalla principal"</em>. Luego toca{' '}
                  <strong>"1. Activar Push en este Celular"</strong> y acepta el permiso.
                </p>
                <p>
                  <strong>• En iPhone / iPad (iOS 16.4+ en Safari):</strong> Apple exige instalar la PWA primero. En Safari toca el botón{' '}
                  <strong>Compartir (cuadrado con flecha ↑)</strong> &rarr; <strong>"Agregar a inicio"</strong>. Abre la app desde el icono creado en tu pantalla de inicio y pulsa{' '}
                  <strong>"1. Activar Push en este Celular"</strong>.
                </p>
                <p>
                  <strong>• ¿Cómo probar con la app cerrada?:</strong> Pulsa el botón azul{' '}
                  <strong>"2. Probar con App Cerrada (5s)"</strong> e inmediatamente sal a la pantalla de inicio o bloquea tu teléfono. En 5 segundos el servidor enviará un Push real de un partido en 🟢 APOSTAR.
                </p>
              </div>
            )}
          </div>

          {/* Status feedback message */}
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

          {/* 1. SELECCIÓN DE CONFIANZA */}
          <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Sliders className="w-4 h-4 text-emerald-500" />
                <span className="font-bold text-slate-900 dark:text-white">
                  Filtro por Nivel de Confianza Mínima
                </span>
              </div>
              <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg">
                &gt;{settings.confidenceThreshold || 70}%
              </span>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center space-x-2 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={settings.highConfidenceOnly}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, highConfidenceOnly: e.target.checked })
                  }
                  className="w-4 h-4 accent-emerald-500 rounded"
                />
                <span>Filtrar únicamente partidos que superen este umbral ({settings.confidenceThreshold || 70}%)</span>
              </label>
            </div>

            <p className="text-[11px] text-slate-500">
              {settings.highConfidenceOnly
                ? `Solo recibirás alertas de partidos con probabilidad calculada mayor a ${settings.confidenceThreshold || 70}%.`
                : 'Recibirás alertas de todos los partidos programados sin restricción de probabilidad mínima.'}
            </p>

            <div className="flex items-center space-x-3 pt-1">
              <input
                type="range"
                min="50"
                max="85"
                step="1"
                value={settings.confidenceThreshold || 70}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    confidenceThreshold: parseInt(e.target.value, 10),
                  })
                }
                className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
            </div>

            {/* Quick preset buttons */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {confidencePresets.map((thresh) => {
                const isActive = (settings.confidenceThreshold || 70) === thresh;
                return (
                  <button
                    key={thresh}
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        confidenceThreshold: thresh,
                        highConfidenceOnly: true,
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                    }`}
                  >
                    &gt;{thresh}%
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. ANTICIPACIÓN: CUÁNTOS MINUTOS ANTES NOTIFICAR */}
          <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-sky-500" />
                <span className="font-bold text-slate-900 dark:text-white">
                  Anticipación: ¿Cuándo notificar antes del partido?
                </span>
              </div>
              <span className="text-xs font-mono font-bold text-sky-600 dark:text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-lg">
                {(settings.advanceMinutes ?? 15) === 0
                  ? 'Al Iniciar'
                  : `${settings.advanceMinutes ?? 15} min antes`}
              </span>
            </div>

            <p className="text-[11px] text-slate-500">
              Elige con cuántos minutos de antelación recibir el aviso de inicio del partido en tu móvil:
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
              {advancePresets.map((opt) => {
                const isSelected = (settings.advanceMinutes ?? 15) === opt.val;
                return (
                  <button
                    key={opt.val}
                    onClick={() =>
                      onUpdateSettings({
                        ...settings,
                        advanceMinutes: opt.val,
                      })
                    }
                    className={`py-1.5 px-2 rounded-xl text-[10px] font-bold text-center transition ${
                      isSelected
                        ? 'bg-sky-600 text-white shadow-xs font-black'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-sky-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. EVENTOS ACTIVOS A NOTIFICAR */}
          <div className="space-y-2 pt-1">
            <span className="font-bold text-slate-900 dark:text-white block text-xs uppercase tracking-wider text-slate-400">
              Tipos de eventos para recibir en el celular:
            </span>

            {/* Toggle: Finalización de partido */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer hover:border-emerald-500/50 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <Award className="w-4 h-4 text-emerald-500" />
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Al Finalizar el Partido (Resultado Oficial y Acierto/Fallo)
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Notifica el marcador final en sets, el ganador oficial y la verificación del modelo.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnFinish ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, notifyOnFinish: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Inicio de partido programado */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer hover:border-sky-500/50 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <Clock className="w-4 h-4 text-sky-500" />
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Aviso Previo al Inicio (Minutos Seleccionados)
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Te avisa {settings.advanceMinutes === 0 ? 'justo al empezar' : `${settings.advanceMinutes || 15} minutos antes`} del salto a pista.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.matchStart ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, matchStart: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Entrada en directo */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer hover:border-rose-500/50 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <Radio className="w-4 h-4 text-rose-500" />
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Cuando Entra en Directo (Primer Servicio en Juego)
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Alerta inmediata en cuanto el partido cambia a estado "En Vivo" en ESPN.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnLiveStart ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, notifyOnLiveStart: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Cancelación, Anulación o Retiro */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer hover:border-indigo-500/50 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <AlertTriangle className="w-4 h-4 text-indigo-400" />
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Cancelaciones, Lluvia o Retiro por Lesión
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Avisa de suspensiones, walkovers o retiros (computados como empate sin penalización).
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnCancellation ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, notifyOnCancellation: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Detección de lesiones en internet */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer hover:border-purple-500/50 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <Sparkles className="w-4 h-4 text-purple-500" />
                  <span className="font-bold text-slate-900 dark:text-white block">
                    Reportes Médicos y Lesiones Detectadas en Internet
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Aviso instantáneo cuando el rastreador de Google Search detecta molestias físicas de un tenista.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.notifyOnInjuryAlert ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, notifyOnInjuryAlert: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Auto-validar y calibrar en la nube automáticamente */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/60 dark:border-emerald-800/40 cursor-pointer hover:border-emerald-500 transition">
              <div className="pr-2">
                <div className="flex items-center space-x-2">
                  <Cloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-bold text-emerald-900 dark:text-emerald-300 block">
                    Auto-Validar y Calibrar en la Nube al Finalizar
                  </span>
                </div>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400/80 block mt-0.5">
                  El sistema detecta automáticamente el marcador final, registra Acertó/Falló, recalibra los pesos y guarda en la nube.
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoValidationEnabled ?? true}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, autoValidationEnabled: e.target.checked })
                }
                className="mt-1 w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {/* Toggle: Sonido y Vibración */}
            <label className="flex items-start justify-between p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 cursor-pointer">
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
                    Efecto sonoro de raqueta al acertar y vibración física en tu celular.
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

          {/* 4. PROBAR NOTIFICACIONES */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white border border-slate-700 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-200 flex items-center space-x-1.5">
                <Send className="w-3.5 h-3.5 text-emerald-400" />
                <span>Comprobar que Funciona (Envío de Prueba al Celular)</span>
              </span>
              <span className="text-[10px] text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full font-mono">
                Test en Vivo
              </span>
            </div>

            {/* Choose test scenario */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setTestType('finish')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'finish'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                🏆 Finalizado (Acierto)
              </button>
              <button
                type="button"
                onClick={() => setTestType('start')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'start'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                ⏰ Inicio de Partido
              </button>
              <button
                type="button"
                onClick={() => setTestType('live')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'live'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                🔴 En Directo (Live)
              </button>
              <button
                type="button"
                onClick={() => setTestType('cancel')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'cancel'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                ⚠️ Retiro / Lluvia
              </button>
              <button
                type="button"
                onClick={() => setTestType('high_conf')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'high_conf'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                🔥 Alta Confianza
              </button>
              <button
                type="button"
                onClick={() => setTestType('injury')}
                className={`py-1.5 px-2 rounded-xl text-[10px] font-bold border transition ${
                  testType === 'injury'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-extrabold shadow-xs'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                🚨 Alerta Médica
              </button>
            </div>

            <button
              onClick={() => handleSendTestNotification(testType)}
              disabled={isSending}
              className="w-full flex items-center justify-center space-x-2 py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-98 text-slate-950 font-black text-xs sm:text-sm shadow-md transition disabled:opacity-50"
            >
              {isSending ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-slate-950" />
                  <span>Enviando notificación al dispositivo...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4 text-slate-950" />
                  <span>Probar Notificación Seleccionada Ahora</span>
                </>
              )}
            </button>
            <p className="text-center text-[10px] text-slate-400">
              Emite vibración en el móvil, campanazo de tenis y aviso en la barra superior del celular.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center space-x-1">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Guardado Permanente: &gt;{settings.confidenceThreshold || 70}% • {settings.advanceMinutes ?? 15}m antes</span>
            </span>
            <p className="text-[10px] text-slate-400">
              Nunca se restablece a valores por defecto al cerrar la app o apagar el móvil.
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
            Guardar Configuración y Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
