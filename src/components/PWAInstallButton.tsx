import React, { useState } from 'react';
import { usePWAInstall } from '../utils/usePWAInstall';
import { Smartphone, X, Check, Laptop } from 'lucide-react';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // If already installed as standalone PWA
  if (isInstalled) {
    return (
      <span className="hidden sm:inline-flex items-center space-x-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
        <Check className="w-3 h-3 text-emerald-500" />
        <span>App Nativa</span>
      </span>
    );
  }

  // Chromium / Android / Desktop prompt available
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white transition shadow-xs"
        title="Instalar AcePredict en tu celular o PC como aplicación nativa"
      >
        <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
        <span className="hidden sm:inline">Instalar App</span>
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => setShowGuide(true)}
        className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition"
        title="Instalar AcePredict en tu celular o PC"
      >
        <Smartphone className="w-3.5 h-3.5 text-emerald-500" />
        <span className="hidden sm:inline">Instalar App</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center">
                <Smartphone className="w-4 h-4 text-emerald-500 mr-1.5" />
                Instalar como App Nativa (PWA)
              </h4>
              <button
                onClick={() => setShowGuide(false)}
                className="p-1 rounded-md text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-600 dark:text-slate-300 mb-3 leading-relaxed">
              AcePredict funciona sin conexión, a pantalla completa y sin barras de navegación como una app de App Store o Play Store.
            </p>

            <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              {isIOS ? (
                <>
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center text-[11px] mb-1">
                    <Smartphone className="w-3.5 h-3.5 mr-1 text-slate-500" /> En iPhone / iPad (Safari):
                  </div>
                  <div className="flex items-start space-x-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <span>Toca el botón <strong>Compartir</strong> en la barra inferior de Safari.</span>
                  </div>
                  <div className="flex items-start space-x-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <span>Baja y pulsa <strong>&quot;Añadir a pantalla de inicio&quot;</strong>.</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="font-semibold text-slate-900 dark:text-white flex items-center text-[11px] mb-1">
                    <Smartphone className="w-3.5 h-3.5 mr-1 text-slate-500" /> En Celular Android (Chrome / Edge):
                  </div>
                  <div className="flex items-start space-x-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      1
                    </span>
                    <span>Toca los tres puntos <strong>(⋮)</strong> en la esquina superior derecha del navegador.</span>
                  </div>
                  <div className="flex items-start space-x-2">
                    <span className="w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                      2
                    </span>
                    <span>Selecciona <strong>&quot;Instalar aplicación&quot;</strong> o <strong>&quot;Añadir a pantalla principal&quot;</strong>.</span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                    <Laptop className="w-3 h-3 inline mr-1" />
                    En Computador: Pulsa el icono de instalar en la barra de direcciones de Chrome o Edge.
                  </div>
                </>
              )}
            </div>

            <button
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white font-bold text-xs hover:bg-slate-800 dark:hover:bg-slate-700 transition"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
