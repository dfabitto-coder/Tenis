import React, { useState } from 'react';
import { ApiConfigSettings } from '../types/tennis';
import {
  Database,
  X,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Server,
  Zap,
  Globe,
  Radio,
} from 'lucide-react';

interface ApiConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: ApiConfigSettings;
  onUpdateConfig: (newConfig: ApiConfigSettings) => void;
  onForceRefresh: () => void;
}

export const ApiConfigModal: React.FC<ApiConfigModalProps> = ({
  isOpen,
  onClose,
  config,
  onUpdateConfig,
  onForceRefresh,
}) => {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    latencyMs?: number;
    provider?: string;
  } | null>(null);

  if (!isOpen) return null;

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/tennis/test-external-api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: config.preferredProvider,
          apiKey: config.customApiKey,
          customUrl: config.customApiUrl,
        }),
      });
      const data = await res.json();
      setTestResult({
        success: data.connected || false,
        message: data.message || 'Respuesta recibida correctamente.',
        latencyMs: data.latencyMs,
        provider: data.provider,
      });
    } catch (err: any) {
      setTestResult({
        success: false,
        message: 'Error al conectar con la API externa.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-lime-500/20 text-lime-400 border border-lime-500/30">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                Integración con APIs Externas de Tenis
              </h3>
              <p className="text-xs text-slate-400">
                Conexión en vivo con marcadores, rankings y resultados oficiales
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300">
          {/* Active status */}
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <span className="flex h-3 w-3 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <div>
                <span className="font-bold text-emerald-900 dark:text-emerald-300 block text-xs">
                  Feed de Tenis en Directo Conectado
                </span>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  ESPN Tennis Scoreboard API + Base de Datos Oficial ATP/WTA
                </span>
              </div>
            </div>
            <button
              onClick={onForceRefresh}
              className="p-2 rounded-xl bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-600 transition"
              title="Refrescar datos ahora"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Provider selector */}
          <div>
            <label className="font-bold text-slate-900 dark:text-white block mb-1">
              Proveedor de Datos en Vivo:
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateConfig({ ...config, preferredProvider: 'auto_live' })
                }
                className={`p-3 rounded-xl border text-left transition ${
                  config.preferredProvider === 'auto_live'
                    ? 'border-lime-500 bg-lime-50/50 dark:bg-lime-950/30 text-lime-800 dark:text-lime-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="font-bold text-xs flex items-center">
                  <Radio className="w-3.5 h-3.5 mr-1 text-lime-500" />
                  ESPN Live Tennis
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Automático, gratuito y sin cuotas
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onUpdateConfig({ ...config, preferredProvider: 'custom' })
                }
                className={`p-3 rounded-xl border text-left transition ${
                  config.preferredProvider === 'custom'
                    ? 'border-lime-500 bg-lime-50/50 dark:bg-lime-950/30 text-lime-800 dark:text-lime-300'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="font-bold text-xs flex items-center">
                  <Globe className="w-3.5 h-3.5 mr-1 text-lime-500" />
                  API Personalizada
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  RapidAPI / API-Tennis propia
                </div>
              </button>
            </div>
          </div>

          {/* Custom API Credentials (if selected) */}
          {config.preferredProvider === 'custom' && (
            <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
              <div>
                <label className="font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                  API Key externa (Opcional):
                </label>
                <input
                  type="password"
                  placeholder="Introduce tu clave de API-Tennis / RapidAPI"
                  value={config.customApiKey}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, customApiKey: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>
              <div>
                <label className="font-semibold text-slate-800 dark:text-slate-200 block mb-1">
                  URL del Endpoint:
                </label>
                <input
                  type="text"
                  placeholder="https://api.tennis-live.com/v1/matches"
                  value={config.customApiUrl}
                  onChange={(e) =>
                    onUpdateConfig({ ...config, customApiUrl: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>
            </div>
          )}

          {/* Auto Refresh interval */}
          <div>
            <label className="font-bold text-slate-900 dark:text-white block mb-1">
              Frecuencia de Actualización Automática de Marcadores:
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Cada 30s', val: 30 },
                { label: 'Cada 60s', val: 60 },
                { label: 'Manual', val: 0 },
              ].map((item) => (
                <button
                  key={item.val}
                  type="button"
                  onClick={() =>
                    onUpdateConfig({
                      ...config,
                      autoRefreshIntervalSeconds: item.val,
                    })
                  }
                  className={`py-2 px-3 rounded-xl border text-center font-bold text-xs transition ${
                    config.autoRefreshIntervalSeconds === item.val
                      ? 'bg-slate-900 text-white dark:bg-lime-500 dark:text-slate-950 border-transparent'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Test Connection Button */}
          <div className="pt-2">
            <button
              onClick={handleTestConnection}
              disabled={testing}
              className="w-full flex items-center justify-center space-x-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              <span>{testing ? 'Comprobando Conexión...' : 'Probar Conexión con Servidor Externo'}</span>
            </button>

            {testResult && (
              <div
                className={`mt-2.5 p-3 rounded-xl flex items-start space-x-2 text-xs ${
                  testResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                }`}
              >
                {testResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-bold block">{testResult.message}</span>
                  {testResult.latencyMs && (
                    <span className="text-[11px] text-slate-500 block">
                      Latencia de respuesta: {testResult.latencyMs} ms
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-lime-500 text-slate-950 hover:bg-lime-600 transition"
          >
            Guardar Configuración
          </button>
        </div>
      </div>
    </div>
  );
};
