import React, { useState, useMemo, useEffect } from 'react';
import {
  MatchOddsComparison,
  PlayerBetOption,
  saveOddsApiKey,
  saveBankroll,
  DEFAULT_BANKROLL,
  getOrCreateMatchOdds,
  RiskProfileSettings,
  SemaphoreThresholds,
  evaluateShadowGate,
} from '../services/oddsService';
import { ShadowBet, TennisMatch } from '../types/tennis';
import {
  TrendingUp,
  Key,
  ShieldCheck,
  Percent,
  CheckCircle2,
  AlertCircle,
  XCircle,
  HelpCircle,
  ExternalLink,
  ChevronRight,
  Sparkles,
  Info,
  Zap,
  Star,
  AlertTriangle,
} from 'lucide-react';

export type OddsFilterType = 'all' | 'apostar' | 'dudoso' | 'no_apostar' | 'double_signal';

interface RecommendedBetsSectionProps {
  oddsMap: Map<string, MatchOddsComparison>;
  bankroll: number;
  apiKey: string;
  onUpdateBankroll: (newBankroll: number) => void;
  onUpdateApiKey: (newKey: string) => void;
  onRefreshOdds: () => void;
  isLoading: boolean;
  topMatches?: TennisMatch[];
  title?: string;
  statusFilter?: OddsFilterType;
  onStatusFilterChange?: (newFilter: OddsFilterType) => void;
  riskSettings?: RiskProfileSettings;
  semaphoreThresholds?: SemaphoreThresholds;
  shadowBets?: ShadowBet[];
}

export const RecommendedBetsSection: React.FC<RecommendedBetsSectionProps> = ({
  oddsMap,
  bankroll,
  apiKey,
  onUpdateBankroll,
  onUpdateApiKey,
  onRefreshOdds,
  isLoading,
  topMatches,
  title,
  statusFilter,
  onStatusFilterChange,
  riskSettings,
  semaphoreThresholds,
  shadowBets,
}) => {
  const shadowGate = useMemo(() => evaluateShadowGate(shadowBets), [shadowBets]);
  const [showConfig, setShowConfig] = useState(false);
  const [inputKey, setInputKey] = useState(apiKey);
  const [inputBankroll, setInputBankroll] = useState(String(bankroll));

  useEffect(() => {
    setInputKey(apiKey);
  }, [apiKey]);

  useEffect(() => {
    setInputBankroll(String(bankroll));
  }, [bankroll]);
  const [localFilterView, setLocalFilterView] = useState<OddsFilterType>('all');
  const activeFilter = statusFilter !== undefined ? statusFilter : localFilterView;

  const handleFilterClick = (filter: OddsFilterType) => {
    const nextFilter = activeFilter === filter ? 'all' : filter;
    if (onStatusFilterChange) {
      onStatusFilterChange(nextFilter);
    } else {
      setLocalFilterView(nextFilter);
    }
  };

  // Guarantee 100% sync: evaluate every single match in topMatches using getOrCreateMatchOdds
  const comparisons = useMemo(() => {
    if (topMatches && topMatches.length > 0) {
      return topMatches.map((m) =>
        getOrCreateMatchOdds(m, oddsMap, bankroll, riskSettings, semaphoreThresholds, shadowBets)
      );
    }
    return Array.from(oddsMap.values());
  }, [topMatches, oddsMap, bankroll, riskSettings, semaphoreThresholds, shadowBets]);

  // Aggregate bet options across all evaluated matches
  const allBetOptions: { comparison: MatchOddsComparison; option: PlayerBetOption }[] = [];
  comparisons.forEach((comp) => {
    if (comp.bestOptionP1) allBetOptions.push({ comparison: comp, option: comp.bestOptionP1 });
    if (comp.bestOptionP2) allBetOptions.push({ comparison: comp, option: comp.bestOptionP2 });
  });

  // Sort valid actionable live options first; push out-of-range (>7%) and fallback/approx rows to the bottom
  const rankOption = (entry: { comparison: MatchOddsComparison; option: PlayerBetOption }): number => {
    if (entry.option.status === 'APOSTAR') return 4;
    if (entry.option.status === 'DUDOSO') return 3;
    if (entry.option.isShadowCandidate) return 2;
    const isFallback = !entry.comparison.isLiveApi;
    const isOutOfRange = entry.option.isEdgeOutOfRange || entry.option.edge > 7.0;
    if (!isFallback && !isOutOfRange) return 1;
    return 0;
  };
  allBetOptions.sort((a, b) => {
    const rDiff = rankOption(b) - rankOption(a);
    if (rDiff !== 0) return rDiff;
    return b.option.edge - a.option.edge;
  });

  // Filter categories
  const greenBets = allBetOptions.filter((b) => b.option.status === 'APOSTAR');
  const doubleSignalBets = allBetOptions.filter((b) => b.option.isDoubleSignal);
  const beatsPinnacleBets = allBetOptions.filter((b) => b.option.beatsPinnacleFair);
  const yellowBets = allBetOptions.filter((b) => b.option.status === 'DUDOSO');
  const redBets = allBetOptions.filter((b) => b.option.status === 'NO_APOSTAR');

  // Displayed options based on subfilter
  const displayedBets =
    activeFilter === 'double_signal'
      ? doubleSignalBets
      : activeFilter === 'apostar'
      ? greenBets
      : activeFilter === 'dudoso'
      ? yellowBets
      : activeFilter === 'no_apostar'
      ? redBets
      : allBetOptions;

  // Total Kelly suggested allocation
  const totalSuggestedKellyUnits = greenBets.reduce(
    (sum, b) => sum + b.option.kellyStakeUnits,
    0
  );

  const defaultTitle = comparisons.length > 5
    ? `🎯 Apuestas Recomendadas & Semáforo de Valor (${comparisons.length} Partidos)`
    : '🎯 Apuestas Recomendadas (Top 5)';

  const displayTitle = title || defaultTitle;

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = inputKey.trim();
    saveOddsApiKey(cleanKey);
    onUpdateApiKey(cleanKey);

    const numBank = parseFloat(inputBankroll);
    if (!isNaN(numBank) && numBank > 0) {
      saveBankroll(numBank);
      onUpdateBankroll(numBank);
    }

    setShowConfig(false);
    onRefreshOdds();
  };

  return (
    <div className="bg-white dark:bg-[#111827] border-2 border-emerald-500/40 dark:border-emerald-500/30 rounded-2xl p-4 sm:p-5 mb-4 shadow-sm relative overflow-hidden">
      {/* Decorative top accent */}
      <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500" />

      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3.5 border-b border-slate-100 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center space-x-2">
            <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="w-5 h-5" />
            </span>
            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <span>{displayTitle}</span>
              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                Pinnacle, Bet365, DraftKings, FanDuel & Más
              </span>
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {shadowGate.isLocked
              ? `Bloqueo duro de Modo Sombra activo (${shadowGate.settledCount}/${shadowGate.requiredCount} liquidadas · ROI ${shadowGate.roi >= 0 ? '+' : ''}${shadowGate.roi.toFixed(2)}%): el motor bloquea señales APOSTAR y stake real hasta superar 50 apuestas liquidadas con beneficio positivo.`
              : `Validación Sombra superada (${shadowGate.settledCount} liquidadas · ROI +${shadowGate.roi.toFixed(2)}%): señales reales habilitadas solo con ranking oficial y cuotas reales de mercado.`}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={() => setShowConfig(!showConfig)}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition"
            title="Configurar banca y API Key gratuita de The Odds API"
          >
            <Key className="w-3.5 h-3.5 text-emerald-500" />
            <span>Configurar Cuotas & Banca</span>
          </button>
        </div>
      </div>

      {/* Real Data Provenance Transparency Notice & Quota Monitor (500 req/month) */}
      {(() => {
        const hasLiveApi = comparisons.some((c) => c.isLiveApi);
        const hasFallbackExternal = comparisons.some(
          (c) => c.oddsSource === 'fallback_1' || c.oddsSource === 'fallback_2'
        );
        return (
          <div className={`p-2.5 rounded-xl border mb-3.5 text-xs flex items-center justify-between gap-2 flex-wrap ${
            hasLiveApi
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
          }`}>
            <div className="flex items-center space-x-2">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${hasLiveApi ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
              <span className="font-semibold">
                {hasLiveApi
                  ? `The Odds API En Vivo: Conexión real con múltiples casas (Pinnacle, Bet365, DraftKings, FanDuel...). ${
                      comparisons[0]?.requestsRemaining !== undefined && comparisons[0]?.requestsRemaining !== null
                        ? `Cuota: ${comparisons[0].requestsRemaining} peticiones restantes / 500 mensuales.`
                        : 'Protección de cuota activa.'
                    } Caché inteligente de 25 min para evitar consumo innecesario.`
                  : hasFallbackExternal
                  ? 'Respaldo de Cuotas Activo: The Odds API no devolvió cuotas reales; usando fuentes de respaldo gratuitas (Polymarket / Bet Better) y cuota estimada donde no hay cobertura.'
                  : 'Cuota estimada del modelo activa: The Odds API sin cuota o sin eventos disponibles. Mostrando cuotas aproximadas (1 / probabilidad con margen 5%).'}
              </span>
            </div>
            {!apiKey && (
              <button
                onClick={() => setShowConfig(true)}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] shrink-0 transition"
              >
                Conectar API Gratuita
              </button>
            )}
          </div>
        );
      })()}

      {/* Configuration drawer */}
      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-4 mb-4 text-xs space-y-3 animate-in fade-in"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <Key className="w-4 h-4 text-emerald-500" />
              Parámetros de Cuotas en Vivo y Gestión de Riesgo
            </span>
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold"
            >
              ✕
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">
                API Key The Odds API (Gratis, sin tarjeta)
              </label>
              <input
                type="text"
                placeholder="Ej: 3a9c7b... (opcional)"
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
              <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                <ExternalLink className="w-3 h-3 text-emerald-500" />
                Obtén tu clave gratis (500 req/mes) en{' '}
                <a
                  href="https://the-odds-api.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 underline font-semibold"
                >
                  the-odds-api.com
                </a>
              </p>
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-300 font-semibold mb-1">
                Banca Total (Unidades de Bankroll)
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="10"
                  max="100000"
                  step="10"
                  value={inputBankroll}
                  onChange={(e) => setInputBankroll(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
                <span className="text-slate-500 font-mono font-bold">u</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-1">
                1/4 Kelly calcula el stake sobre esta banca (máx 3% = {(parseFloat(inputBankroll) || DEFAULT_BANKROLL) * 0.03} u).
              </p>
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition shadow-xs"
            >
              Guardar y Actualizar Cuotas
            </button>
          </div>
        </form>
      )}

      {/* KPI Badges Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-3 mb-4">
        {/* Card 1: 🟢 APOSTAR */}
        <div
          onClick={() => handleFilterClick('apostar')}
          className={`p-2.5 sm:p-3 rounded-xl border transition cursor-pointer ${
            activeFilter === 'apostar'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 hover:border-emerald-400'
          }`}
          title="Filtrar por pronósticos que cumplen con todos los criterios de APOSTAR"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block animate-pulse" />
              🟢 APOSTAR ({riskSettings?.activeMode === 'favoritos_seguros' ? 'Favoritos' : `+${semaphoreThresholds?.greenEdge ?? 4.2}%`})
            </span>
            <span className="text-base font-black text-emerald-700 dark:text-emerald-300 font-mono">
              {greenBets.length}
            </span>
          </div>
          <p className="text-[10px] text-emerald-700/80 dark:text-emerald-300/80 mt-1">
            Cumple perfil de riesgo
          </p>
        </div>

        {/* Card 2: ⭐ DOBLE SEÑAL (Pinnacle Sharp + Modelo) */}
        <div
          onClick={() => handleFilterClick('double_signal')}
          className={`p-2.5 sm:p-3 rounded-xl border transition cursor-pointer ${
            activeFilter === 'double_signal'
              ? 'bg-amber-100 dark:bg-amber-950/80 border-amber-500 ring-2 ring-amber-500/30'
              : 'bg-amber-50/60 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800/80 hover:border-amber-400'
          }`}
          title="Doble señal: El modelo da 🟢 APOSTAR Y la cuota de la casa supera la cuota justa de Pinnacle"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <Star className="w-3 h-3 text-amber-500 fill-amber-400" />
              ⭐ DOBLE SEÑAL
            </span>
            <span className="text-base font-black text-amber-800 dark:text-amber-300 font-mono">
              {doubleSignalBets.length}
            </span>
          </div>
          <p className="text-[10px] text-amber-700/90 dark:text-amber-300/90 mt-1">
            Modelo + Pinnacle Sharp
          </p>
        </div>

        {/* Card 3: 🟡 DUDOSO */}
        <div
          onClick={() => handleFilterClick('dudoso')}
          className={`p-2.5 sm:p-3 rounded-xl border transition cursor-pointer ${
            activeFilter === 'dudoso'
              ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-500 ring-2 ring-amber-500/20'
              : 'bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
          title={`Filtrar por pronósticos con ventaja moderada (+${semaphoreThresholds?.yellowEdge ?? 2.0}% a +${semaphoreThresholds?.greenEdge ?? 4.2}%)`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              🟡 DUDOSO (+{semaphoreThresholds?.yellowEdge ?? 2.0}%-{semaphoreThresholds?.greenEdge ?? 4.2}%)
            </span>
            <span className="text-base font-black text-amber-700 dark:text-amber-300 font-mono">
              {yellowBets.length}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">
            Ventaja intermedia
          </p>
        </div>

        {/* Card 4: 🔴 NO APOSTAR */}
        <div
          onClick={() => handleFilterClick('no_apostar')}
          className={`p-2.5 sm:p-3 rounded-xl border transition cursor-pointer ${
            activeFilter === 'no_apostar'
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 ring-2 ring-rose-500/20'
              : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 hover:border-slate-300'
          }`}
          title="Filtrar por pronósticos sin ventaja (< 2%)"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
              🔴 NO APOSTAR
            </span>
            <span className="text-base font-black text-slate-700 dark:text-slate-300 font-mono">
              {redBets.length}
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-1">Sin ventaja</p>
        </div>

        {/* Card 5: Gestión Kelly */}
        <div className="p-2.5 sm:p-3 rounded-xl border bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/80">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-indigo-800 dark:text-indigo-300 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              1/4 Kelly Total
            </span>
            <span className="text-base font-black text-indigo-700 dark:text-indigo-300 font-mono">
              {totalSuggestedKellyUnits.toFixed(1)} u
            </span>
          </div>
          <p className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-1">
            Banca: {bankroll} u (máx 3%/apuesta)
          </p>
        </div>
      </div>

      {/* Rules Criteria Clarification with Pinnacle Sharp Benchmark info */}
      <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5 mb-3 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-1.5 flex-wrap">
          <Info className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span>
            <strong>Criterio de Valor:</strong> 🟢 APOSTAR = Ventaja &ge; +4.2% | 🟡 DUDOSO = 2% a 4.2% | 🔴 NO APOSTAR = &lt;2%.
          </span>
          <span className="text-indigo-600 dark:text-indigo-400 font-medium">
            • ⚡ <strong>Pinnacle Fair Benchmark:</strong> Desmargena a Pinnacle para obtener la cuota justa real. Si otra casa paga más, hay ineficiencia de mercado.
          </span>
        </div>
        <div className="text-[10px] font-mono font-medium text-slate-500">
          Fórmula Kelly 1/4: <span className="font-bold text-slate-700 dark:text-slate-300">0.25 &times; [(b&middot;p - q) / b]</span> (Máx 3%)
        </div>
      </div>

      {/* Table of Recommended Bets */}
      {displayedBets.length === 0 ? (
        <div className="p-6 text-center text-slate-500 bg-slate-50 dark:bg-slate-900/40 rounded-xl">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2 opacity-80" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {activeFilter === 'apostar' || (greenBets.length === 0 && activeFilter === 'all')
              ? 'No hay partidos que cumplan con este perfil hoy'
              : activeFilter === 'double_signal'
              ? 'No hay pronósticos con Doble Señal en este momento.'
              : activeFilter === 'dudoso'
              ? 'No hay pronósticos con ventaja moderada (DUDOSO).'
              : 'No hay partidos que cumplan con este perfil hoy'}
          </h4>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {activeFilter === 'apostar' || (greenBets.length === 0 && activeFilter === 'all')
              ? 'Ningún partido del circuito cumple simultáneamente todos los criterios configurados para el perfil actual.'
              : 'Puedes cambiar de modo, editar los umbrales o mostrar todas las cuotas.'}
          </p>
          {activeFilter !== 'all' && (
            <button
              onClick={() => handleFilterClick('all')}
              className="mt-3 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition"
            >
              Mostrar todas las cuotas
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <th className="py-2.5 px-3">Estado</th>
                <th className="py-2.5 px-3">Jugador / Rival</th>
                <th className="py-2.5 px-3">Casa &amp; Cuota</th>
                <th className="py-2.5 px-3">Prob. App vs Cuota</th>
                <th className="py-2.5 px-3 text-right">Ventaja (Valor %)</th>
                <th className="py-2.5 px-3 text-right">Monto Sugerido (1/4 Kelly)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {displayedBets.map(({ comparison, option }, idx) => {
                const isGreen = option.status === 'APOSTAR';
                const isYellow = option.status === 'DUDOSO';
                const isRed = option.status === 'NO_APOSTAR';

                return (
                  <tr
                    key={`${comparison.matchId}-${option.playerName}-${idx}`}
                    className={`transition-colors ${
                      option.isDoubleSignal
                        ? 'bg-amber-50/50 dark:bg-amber-950/25 hover:bg-amber-50/70 dark:hover:bg-amber-950/35 border-l-4 border-amber-500'
                        : isGreen
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                        : isYellow
                        ? 'bg-amber-50/30 dark:bg-amber-950/15 hover:bg-amber-50/50 dark:hover:bg-amber-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                    }`}
                  >
                    {/* Status Badge */}
                    <td className="py-3 px-3 shrink-0">
                      <div className="flex flex-col gap-1 items-start">
                        {isGreen ? (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-black text-[10px] bg-emerald-500 text-white shadow-xs">
                            <span>🟢 APOSTAR</span>
                          </span>
                        ) : isYellow ? (
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-black text-[10px] bg-amber-500 text-white shadow-xs">
                            <span>🟡 DUDOSO</span>
                          </span>
                        ) : (
                          <div className="flex flex-col items-start">
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full font-black text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              <span>🔴 NO APOSTAR</span>
                            </span>
                            {option.profileFailureReasons && option.profileFailureReasons.length > 0 && (
                              <span
                                className="text-[9px] text-slate-400 font-mono mt-0.5 leading-tight"
                                title={option.profileFailureReasons.join(' • ')}
                              >
                                {option.profileFailureReasons[0]}
                              </span>
                            )}
                          </div>
                        )}

                        {option.isDoubleSignal && (
                          <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 rounded font-black text-[9px] bg-amber-400 text-slate-900 shadow-xs" title="El modelo proyecta valor Y la cuota supera la cuota justa de Pinnacle">
                            <Star className="w-2.5 h-2.5 fill-slate-900" />
                            <span>DOBLE SEÑAL</span>
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Player / Match */}
                    <td className="py-3 px-3">
                      <div className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm">
                        {option.playerName}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        vs {option.opponentName} &bull; <span className="font-medium">{comparison.tournament}</span>
                      </div>
                    </td>

                    {/* Bookmaker & Odd + Pinnacle Fair Benchmark */}
                    <td className="py-3 px-3">
                      <div className="flex items-center space-x-1.5 font-mono">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                          @{option.odd.toFixed(2)}
                        </span>
                        {comparison.oddsSource === 'model_approx' ? (
                          <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            cuota estimada
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                            {option.bookmaker}
                          </span>
                        )}
                      </div>
                      {comparison.consensus.count > 0 && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          Consenso: @{option.consensusOdd?.toFixed(2) || comparison.consensus?.p1.toFixed(2) || '—'}
                        </div>
                      )}
                      {option.pinnacleFairOdd > 0 && (
                        <div className="text-[10px] font-mono mt-0.5 flex items-center space-x-1">
                          <span className="text-slate-400">Pinnacle Justa:</span>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            @{option.pinnacleFairOdd.toFixed(2)}
                          </span>
                          {option.beatsPinnacleFair && (
                            <span className="text-[9px] font-extrabold text-amber-600 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/80 px-1 rounded border border-amber-300 dark:border-amber-800">
                              +{option.pinnacleEdge}%
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    {/* Probabilities Comparison */}
                    <td className="py-3 px-3 font-mono">
                      <div className="text-xs">
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          {option.appProb.toFixed(1)}%
                        </span>{' '}
                        <span className="text-slate-400 text-[10px]">app</span> vs{' '}
                        <span className="text-slate-600 dark:text-slate-300">
                          {option.impliedProb.toFixed(1)}%
                        </span>{' '}
                        <span className="text-slate-400 text-[10px]">cuota</span>
                      </div>
                      <div className="w-24 bg-slate-200 dark:bg-slate-800 h-1 rounded-full mt-1 overflow-hidden">
                        <div
                          className={`h-full ${
                            isGreen ? 'bg-emerald-500' : isYellow ? 'bg-amber-500' : 'bg-slate-400'
                          }`}
                          style={{ width: `${Math.min(100, option.appProb)}%` }}
                        />
                      </div>
                    </td>

                    {/* Value Edge % */}
                    <td className="py-3 px-3 text-right font-mono">
                      {(() => {
                        const isFallback = !comparison.isLiveApi;
                        const isOutOfRange = !isFallback && (option.isEdgeOutOfRange || option.edge > 7.0);
                        return (
                          <span
                            className={`font-black text-xs sm:text-sm px-2 py-0.5 rounded ${
                              isFallback
                                ? 'text-slate-400 font-medium'
                                : isOutOfRange
                                ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-[11px] font-bold font-sans'
                                : isGreen
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-extrabold'
                                : isYellow
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                : 'text-slate-500'
                            }`}
                            title={
                              isFallback
                                ? 'Sin cuota real multicasa para calcular ventaja'
                                : isOutOfRange
                                ? 'Ventaja bloqueada por superar el límite máximo fiable (+7.0%)'
                                : undefined
                            }
                          >
                            {isFallback
                              ? '—'
                              : isOutOfRange
                              ? 'Fuera de rango'
                              : `${option.edge >= 0 ? '+' : ''}${option.edge.toFixed(1)}%`}
                          </span>
                        );
                      })()}
                    </td>

                    {/* Staking: 1/4 Kelly on Bankroll */}
                    <td className="py-3 px-3 text-right font-mono">
                      {isGreen ? (
                        <div>
                          <div className="font-black text-xs sm:text-sm text-emerald-700 dark:text-emerald-300">
                            {option.kellyStakeUnits.toFixed(1)} u
                          </div>
                          <div className="text-[10px] text-slate-500">
                            ({option.kellyStakePercent.toFixed(1)}% del bank)
                          </div>
                        </div>
                      ) : isYellow ? (
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                          Opcional (Bajo valor)
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400">0.0 u (Pase)</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Details: Odds Source & Refresh */}
      <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 gap-2">
        <div className="flex items-center space-x-2">
          <span className={`w-2 h-2 rounded-full shrink-0 ${comparisons.some((c) => c.isLiveApi) ? 'bg-emerald-500' : 'bg-amber-500'}`} />
          <span>
            {comparisons.some((c) => c.isLiveApi)
              ? <>Cuotas de <strong>Bet365</strong> y <strong>Pinnacle</strong> sincronizadas para ambos jugadores.</>
              : <>Cascada de respaldo activa (<strong>Polymarket</strong> / <strong>Bet Better</strong> / <strong>cuota estimada</strong>) mientras The Odds API no tenga cuotas.</>}
          </span>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={onRefreshOdds}
            disabled={isLoading}
            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-medium transition text-[10px] flex items-center space-x-1"
          >
            <span>{isLoading ? 'Actualizando cuotas...' : 'Actualizar Cuotas'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
