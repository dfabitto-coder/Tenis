import React from 'react';
import { useOnlineStatus } from '../utils/useOnlineStatus';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center space-x-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 shadow-xl">
      <WifiOff className="w-4 h-4 text-slate-400 shrink-0" />
      <span>Modo Sin Conexión — Mostrando datos en caché local.</span>
    </div>
  );
};
