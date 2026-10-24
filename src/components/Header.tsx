import React from 'react';
import {
  Sun,
  Moon,
  RefreshCw,
  Bell,
  CheckCircle2,
  Radio,
  History,
  Shuffle,
  Cloud,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenNotifications: () => void;
  onOpenSimulator: () => void;
  onOpenHistory: () => void;
  onOpenCloudSync: () => void;
  onRefreshData: () => void;
  isRefreshing: boolean;
  accuracyRate: number;
  totalCalibrations: number;
  activeSyncEmail?: string;
  lastSyncedAt?: string | null;
}

export const Header: React.FC<HeaderProps> = ({
  isDark,
  onToggleTheme,
  onOpenNotifications,
  onOpenSimulator,
  onOpenHistory,
  onOpenCloudSync,
  onRefreshData,
  isRefreshing,
  accuracyRate,
  totalCalibrations,
  activeSyncEmail,
  lastSyncedAt,
}) => {
  const formattedSyncTime = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0b0f17]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-6xl mx-auto px-2.5 sm:px-6">
        <div className="flex items-center justify-between h-13 sm:h-14">
          {/* Brand */}
          <div className="flex items-center space-x-2 shrink-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center text-white font-black text-xs sm:text-sm shadow-xs shrink-0">
              T
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="font-extrabold text-xs sm:text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  TENIS
                </span>
                <span className="hidden md:inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1 animate-pulse" />
                  ESPN API Live
                </span>
              </div>
            </div>
          </div>

          {/* Controls - tightly packed for mobile */}
          <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
            {/* Accuracy tracker */}
            <button
              onClick={onOpenHistory}
              className="flex items-center space-x-1 sm:space-x-1.5 text-xs font-medium px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 transition"
              title="Historial de aciertos y diagnóstico de errores"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="hidden md:inline text-slate-500 dark:text-slate-400">Acierto:</span>
              <span className="font-bold font-mono text-slate-900 dark:text-white text-[11px] sm:text-xs">
                {totalCalibrations > 0 ? `${accuracyRate}%` : '--'}
              </span>
              <span className="hidden sm:inline text-[10px] text-slate-400">({totalCalibrations})</span>
            </button>

            {/* Refresh */}
            <button
              onClick={onRefreshData}
              disabled={isRefreshing}
              className="flex items-center space-x-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white transition shadow-xs"
              title="Sincronizar marcadores y partidos del día"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            {/* Cloud User Profile Pill (Upstash Redis) */}
            <button
              onClick={onOpenCloudSync}
              className={`flex items-center space-x-1 sm:space-x-1.5 px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                activeSyncEmail
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-200'
              }`}
              title={
                activeSyncEmail
                  ? `Upstash Redis activo (${activeSyncEmail})${formattedSyncTime ? ` • Última actualización: ${formattedSyncTime}` : ''}`
                  : 'Sincronización Upstash Redis'
              }
            >
              <Cloud className={`w-3.5 h-3.5 shrink-0 ${activeSyncEmail ? 'text-emerald-500' : 'text-slate-400'}`} />
              <div className="flex flex-col items-start leading-none">
                <span className="max-w-[90px] sm:max-w-[130px] truncate text-[10px] sm:text-[11px] font-bold">
                  {activeSyncEmail || 'Upstash'}
                </span>
                {formattedSyncTime && (
                  <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400/90 mt-0.5">
                    Últ. act: {formattedSyncTime}
                  </span>
                )}
              </div>
            </button>

            {/* PWA Install Button (hidden on very small viewports if not needed) */}
            <div className="hidden sm:block">
              <PWAInstallButton />
            </div>

            {/* Notifications */}
            <button
              onClick={onOpenNotifications}
              title="Notificaciones push"
              className="p-1 sm:p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900 transition"
            >
              <Bell className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            {/* Theme Toggle */}
            <button
              onClick={onToggleTheme}
              title={isDark ? 'Modo claro' : 'Modo oscuro'}
              className="p-1 sm:p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900 transition"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-200" /> : <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-600" />}
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
