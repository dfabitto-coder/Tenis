import React, { useState } from 'react';
import {
  RiskProfileSettings,
  SemaphoreThresholds,
  RiskProfileMode,
  DEFAULT_VALUE_PURO_CONFIG,
  DEFAULT_FAVORITOS_SEGUROS_CONFIG,
  DEFAULT_SEMAPHORE_THRESHOLDS,
} from '../services/oddsService';
import {
  Sliders,
  Shield,
  Zap,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Info,
  Sparkles,
} from 'lucide-react';

interface RiskProfileManagerProps {
  riskSettings: RiskProfileSettings;
  semaphoreThresholds: SemaphoreThresholds;
  onUpdateRiskSettings: (newSettings: RiskProfileSettings) => void;
  onUpdateSemaphoreThresholds: (newThresholds: SemaphoreThresholds) => void;
  qualifyingBetsCount: number;
}

export const RiskProfileManager: React.FC<RiskProfileManagerProps> = ({
  riskSettings,
  semaphoreThresholds,
  onUpdateRiskSettings,
  onUpdateSemaphoreThresholds,
  qualifyingBetsCount,
}) => {
  const [showSemaphoreConfig, setShowSemaphoreConfig] = useState(false);

  const handleModeChange = (mode: RiskProfileMode) => {
    onUpdateRiskSettings({
      ...riskSettings,
      activeMode: mode,
    });
  };

  const handleValuePuroChange = (field: 'minEdge' | 'minOdd' | 'maxOdd', val: number) => {
    onUpdateRiskSettings({
      ...riskSettings,
      valuePuro: {
        ...riskSettings.valuePuro,
        [field]: val,
      },
    });
    if (field === 'minEdge') {
      onUpdateSemaphoreThresholds({
        ...semaphoreThresholds,
        greenEdge: val,
      });
    }
  };

  const handleFavoritosChange = (
    field: 'minModelProb' | 'minOdd' | 'maxOdd' | 'minEdge',
    val: number
  ) => {
    onUpdateRiskSettings({
      ...riskSettings,
      favoritosSeguros: {
        ...riskSettings.favoritosSeguros,
        [field]: val,
      },
    });
  };

  const handleResetValuePuro = () => {
    onUpdateRiskSettings({
      ...riskSettings,
      valuePuro: { ...DEFAULT_VALUE_PURO_CONFIG },
    });
    onUpdateSemaphoreThresholds({
      ...semaphoreThresholds,
      greenEdge: DEFAULT_VALUE_PURO_CONFIG.minEdge,
    });
  };

  const handleResetFavoritos = () => {
    onUpdateRiskSettings({
      ...riskSettings,
      favoritosSeguros: { ...DEFAULT_FAVORITOS_SEGUROS_CONFIG },
    });
  };

  const handleResetSemaphore = () => {
    onUpdateSemaphoreThresholds({ ...DEFAULT_SEMAPHORE_THRESHOLDS });
    if (riskSettings.activeMode === 'value_puro') {
      onUpdateRiskSettings({
        ...riskSettings,
        valuePuro: {
          ...riskSettings.valuePuro,
          minEdge: DEFAULT_SEMAPHORE_THRESHOLDS.greenEdge,
        },
      });
    }
  };

  const isValuePuroActive = riskSettings.activeMode === 'value_puro';
  const isFavoritosActive = riskSettings.activeMode === 'favoritos_seguros';

  return (
    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 mb-4 shadow-xs">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-0.5">
          <div className="flex items-center space-x-2">
            <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Sliders className="w-4 h-4" />
            </span>
            <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <span>Perfiles de Riesgo y Filtro de Apuestas</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                100% Personalizable
              </span>
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Elige tu estrategia y ajusta sus parámetros. La app <strong className="text-emerald-600 dark:text-emerald-400">SOLO marcará 🟢 APOSTAR</strong> si el partido cumple con todos los filtros de tu perfil activo.
          </p>
        </div>

        {/* Mode Selector Radio Pills */}
        <div className="flex items-center space-x-1.5 bg-slate-100 dark:bg-slate-900/90 p-1 rounded-xl self-start sm:self-auto border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => handleModeChange('value_puro')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              isValuePuroActive
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Modo Value Puro</span>
          </button>
          <button
            onClick={() => handleModeChange('favoritos_seguros')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              isFavoritosActive
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Modo Favoritos Seguros</span>
          </button>
        </div>
      </div>

      {/* Grid of the 2 Risk Profiles with visible, editable inputs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-3.5">
        {/* Profile 1: Value Puro Card */}
        <div
          className={`rounded-xl p-3.5 border transition-all ${
            isValuePuroActive
              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-slate-50/40 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-90'
          }`}
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center space-x-2">
              <span className={`p-1 rounded-md ${isValuePuroActive ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
                <Zap className="w-3.5 h-3.5" />
              </span>
              <div>
                <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>Modo "Value Puro"</span>
                  {isValuePuroActive && (
                    <span className="text-[9px] uppercase font-bold px-1.5 py-0.2 rounded bg-emerald-500 text-white">
                      ACTIVO
                    </span>
                  )}
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Prioriza desajustes matemáticos frente a las cuotas del mercado.
                </p>
              </div>
            </div>

            <button
              onClick={handleResetValuePuro}
              className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center space-x-1 transition"
              title="Restablecer valores por defecto de Value Puro"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Por defecto</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            {/* Ventaja mínima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Ventaja mín. (Edge)
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.1"
                  value={riskSettings.valuePuro.minEdge}
                  onChange={(e) => handleValuePuroChange('minEdge', parseFloat(e.target.value) || 0)}
                  className="w-full pl-2 pr-5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
                <span className="absolute right-2 top-2 text-[10px] font-bold text-slate-400">%</span>
              </div>
              <span className="text-[9px] text-slate-400">Por defecto: +4.2%</span>
            </div>

            {/* Cuota mínima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Cuota mínima
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                max="20"
                value={riskSettings.valuePuro.minOdd}
                onChange={(e) => handleValuePuroChange('minOdd', parseFloat(e.target.value) || 1.01)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
              <span className="text-[9px] text-slate-400">Por defecto: 1.01</span>
            </div>

            {/* Cuota máxima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Cuota máxima
              </label>
              <input
                type="number"
                step="0.1"
                min="1.05"
                max="50"
                value={riskSettings.valuePuro.maxOdd}
                onChange={(e) => handleValuePuroChange('maxOdd', parseFloat(e.target.value) || 15.0)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
              <span className="text-[9px] text-slate-400">Por defecto: 15.0</span>
            </div>
          </div>
        </div>

        {/* Profile 2: Favoritos Seguros Card */}
        <div
          className={`rounded-xl p-3.5 border transition-all ${
            isFavoritosActive
              ? 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-500 ring-2 ring-indigo-500/20'
              : 'bg-slate-50/40 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-90'
          }`}
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center space-x-2">
              <span className={`p-1 rounded-md ${isFavoritosActive ? 'bg-indigo-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
                <Shield className="w-3.5 h-3.5" />
              </span>
              <div>
                <h4 className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>Modo "Favoritos Seguros"</span>
                  {isFavoritosActive && (
                    <span className="text-[9px] uppercase font-bold px-1.5 py-0.2 rounded bg-indigo-600 text-white">
                      ACTIVO
                    </span>
                  )}
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Alta probabilidad del algoritmo con cuotas controladas.
                </p>
              </div>
            </div>

            <button
              onClick={handleResetFavoritos}
              className="text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center space-x-1 transition"
              title="Restablecer valores por defecto de Favoritos Seguros"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Por defecto</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {/* Probabilidad mínima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Prob. mín. modelo
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="1"
                  min="50"
                  max="99"
                  value={riskSettings.favoritosSeguros.minModelProb}
                  onChange={(e) => handleFavoritosChange('minModelProb', parseFloat(e.target.value) || 65)}
                  className="w-full pl-2 pr-5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
                <span className="absolute right-2 top-2 text-[10px] font-bold text-slate-400">%</span>
              </div>
              <span className="text-[9px] text-slate-400">Defecto: 65%</span>
            </div>

            {/* Cuota mínima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Cuota mínima
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                max="10"
                value={riskSettings.favoritosSeguros.minOdd}
                onChange={(e) => handleFavoritosChange('minOdd', parseFloat(e.target.value) || 1.3)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
              />
              <span className="text-[9px] text-slate-400">Defecto: 1.30</span>
            </div>

            {/* Cuota máxima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Cuota máxima
              </label>
              <input
                type="number"
                step="0.01"
                min="1.05"
                max="10"
                value={riskSettings.favoritosSeguros.maxOdd}
                onChange={(e) => handleFavoritosChange('maxOdd', parseFloat(e.target.value) || 1.65)}
                className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
              />
              <span className="text-[9px] text-slate-400">Defecto: 1.65</span>
            </div>

            {/* Ventaja mínima */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                Ventaja mín.
              </label>
              <div className="relative">
                <input
                  type="number"
                  step="0.1"
                  value={riskSettings.favoritosSeguros.minEdge}
                  onChange={(e) => handleFavoritosChange('minEdge', parseFloat(e.target.value) || 1.0)}
                  className="w-full pl-2 pr-5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
                <span className="absolute right-2 top-2 text-[10px] font-bold text-slate-400">%</span>
              </div>
              <span className="text-[9px] text-slate-400">Defecto: +1%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Profile result indicator or exact User-Required Alert when empty */}
      <div className="mt-3">
        {qualifyingBetsCount === 0 ? (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-center justify-between text-xs font-bold shadow-xs">
            <div className="flex items-center space-x-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>No hay partidos que cumplan con este perfil hoy</span>
            </div>
            <span className="text-[11px] font-normal text-amber-700/80 dark:text-amber-400/80 hidden sm:inline">
              (Ajusta los filtros o cambia de modo)
            </span>
          </div>
        ) : (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-300 flex items-center justify-between text-xs font-medium">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                <strong>{qualifyingBetsCount} partido(s)</strong> cumplen con todos los requisitos del <strong>{isValuePuroActive ? 'Modo Value Puro' : 'Modo Favoritos Seguros'}</strong>.
              </span>
            </div>
            <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-bold">
              Marcados como 🟢 APOSTAR
            </span>
          </div>
        )}
      </div>

      {/* TAREA 3: Collapsible Semaphore Thresholds Section */}
      <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800">
        <button
          onClick={() => setShowSemaphoreConfig(!showSemaphoreConfig)}
          className="w-full flex items-center justify-between py-1 text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
        >
          <div className="flex items-center space-x-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />
            <span>Configuración de Umbrales del Semáforo (🟢 Verde / 🟡 Amarillo / 🔴 Rojo)</span>
          </div>
          <div className="flex items-center space-x-2 text-[11px] text-slate-500">
            <span>
              Verde: <strong>+{semaphoreThresholds.greenEdge}%</strong> • Amarillo: <strong>+{semaphoreThresholds.yellowEdge}%</strong>
            </span>
            {showSemaphoreConfig ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </button>

        {showSemaphoreConfig && (
          <div className="mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div>
                <h5 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>Umbrales Globales del Semáforo</span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">
                    (Se aplican inmediatamente a todos los partidos)
                  </span>
                </h5>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Modifica los porcentajes de ventaja matemática mínima (Value Edge) para clasificar cada oportunidad.
                </p>
              </div>

              <button
                onClick={handleResetSemaphore}
                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 flex items-center space-x-1 transition self-start sm:self-auto"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Restablecer estándar (+4.2% / +2.0%)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Umbral Verde */}
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300 mb-1">
                  <span>🟢 APOSTAR (Verde)</span>
                  <span className="text-[10px] font-mono">Por defecto: +4.2%</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    value={semaphoreThresholds.greenEdge}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value) || 0;
                      onUpdateSemaphoreThresholds({
                        ...semaphoreThresholds,
                        greenEdge: val,
                      });
                      if (riskSettings.activeMode === 'value_puro') {
                        onUpdateRiskSettings({
                          ...riskSettings,
                          valuePuro: {
                            ...riskSettings.valuePuro,
                            minEdge: val,
                          },
                        });
                      }
                    }}
                    className="w-full pl-2 pr-6 py-1 rounded border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                  />
                  <span className="absolute right-2 top-1.5 text-[10px] font-bold text-slate-400">%</span>
                </div>
                <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80 mt-1">
                  Ventaja &ge; +{semaphoreThresholds.greenEdge}%
                </p>
              </div>

              {/* Umbral Amarillo */}
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
                <div className="flex items-center justify-between text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">
                  <span>🟡 DUDOSO (Amarillo)</span>
                  <span className="text-[10px] font-mono">Por defecto: +2.0%</span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    value={semaphoreThresholds.yellowEdge}
                    onChange={(e) =>
                      onUpdateSemaphoreThresholds({
                        ...semaphoreThresholds,
                        yellowEdge: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full pl-2 pr-6 py-1 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs font-bold focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
                  />
                  <span className="absolute right-2 top-1.5 text-[10px] font-bold text-slate-400">%</span>
                </div>
                <p className="text-[10px] text-amber-700/80 dark:text-amber-300/80 mt-1">
                  Ventaja entre +{semaphoreThresholds.yellowEdge}% y +{semaphoreThresholds.greenEdge}%
                </p>
              </div>

              {/* Rojo Explicativo */}
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs font-bold text-rose-800 dark:text-rose-300 mb-1">
                  <span>🔴 NO APOSTAR (Rojo)</span>
                  <span className="text-[10px] font-mono">Sin ventaja</span>
                </div>
                <div className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300 py-1">
                  &lt; +{semaphoreThresholds.yellowEdge}%
                </div>
                <p className="text-[10px] text-rose-700/80 dark:text-rose-300/80 mt-1">
                  No alcanza la ventaja mínima requerida
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
