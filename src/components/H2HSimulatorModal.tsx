import React, { useState } from 'react';
import { ModelWeights, TennisMatch } from '../types/tennis';
import { INITIAL_REAL_MATCHES } from '../data/realTennisData';
import { computeMatchPrediction } from '../utils/supervisedEngine';
import {
  Shuffle,
  X,
  Trophy,
  Sparkles,
  ArrowRight,
  Layers,
} from 'lucide-react';

interface H2HSimulatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  weights: ModelWeights;
}

export const H2HSimulatorModal: React.FC<H2HSimulatorModalProps> = ({
  isOpen,
  onClose,
  weights,
}) => {
  // Extract all distinct players from INITIAL_REAL_MATCHES
  const playersMap = new Map();
  INITIAL_REAL_MATCHES.forEach((m) => {
    playersMap.set(m.player1.id, m.player1);
    playersMap.set(m.player2.id, m.player2);
  });
  const allPlayers = Array.from(playersMap.values());

  const [player1Id, setPlayer1Id] = useState<string>(allPlayers[0]?.id || 'p-sinner');
  const [player2Id, setPlayer2Id] = useState<string>(allPlayers[1]?.id || 'p-alcaraz');
  const [surface, setSurface] = useState<'Hard' | 'Clay' | 'Grass'>('Hard');

  if (!isOpen) return null;

  const p1 = allPlayers.find((p) => p.id === player1Id) || allPlayers[0];
  const p2 = allPlayers.find((p) => p.id === player2Id) || allPlayers[1];

  // Construct a match instance to evaluate with computeMatchPrediction
  const testMatch: TennisMatch = {
    id: 'sim-match',
    tournament: `Simulación ATP Tour en ${surface}`,
    category: 'ATP 1000',
    surface,
    court: 'Pista Central',
    round: 'Final',
    status: 'scheduled',
    scheduledTime: 'Simulado',
    player1: p1,
    player2: p2,
    h2h: {
      p1Wins: 4,
      p2Wins: 4,
      matches: [],
    },
    aiPrediction: {
      predictedWinnerId: p1.id,
      winProbability: 50,
      confidenceTier: 'medium',
      expectedSets: '2 - 1',
      keyFactors: [],
      tacticalAnalysis: '',
      featureContributions: { h2h: 20, surface: 20, ranking: 20, recentForm: 20, serveMetrics: 20 },
    },
    userFeedback: 'pending',
    dataSource: 'ATP/WTA Official Feed',
  };

  const simulatedPrediction = computeMatchPrediction(testMatch, weights);
  const isP1SimulatedWinner = simulatedPrediction.predictedWinnerId === p1.id;
  const simWinner = isP1SimulatedWinner ? p1 : p2;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-lime-500/20 text-lime-400 border border-lime-500/30">
              <Shuffle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">
                Simulador Predictivo H2H
              </h3>
              <p className="text-xs text-slate-400">
                Calcula pronósticos aplicando tus pesos supervisados actuales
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

        {/* Form Body */}
        <div className="p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300">
          <div className="grid grid-cols-2 gap-3">
            {/* Player 1 Select */}
            <div>
              <label className="font-bold text-slate-900 dark:text-white block mb-1">
                Jugador 1:
              </label>
              <select
                value={player1Id}
                onChange={(e) => setPlayer1Id(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
              >
                {allPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (#{p.stats.rank})
                  </option>
                ))}
              </select>
            </div>

            {/* Player 2 Select */}
            <div>
              <label className="font-bold text-slate-900 dark:text-white block mb-1">
                Jugador 2:
              </label>
              <select
                value={player2Id}
                onChange={(e) => setPlayer2Id(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
              >
                {allPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (#{p.stats.rank})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Surface selector */}
          <div>
            <label className="font-bold text-slate-900 dark:text-white block mb-1">
              Superficie del Encuentro:
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['Hard', 'Clay', 'Grass'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSurface(s)}
                  className={`py-2 px-3 rounded-xl border font-bold transition text-center ${
                    surface === s
                      ? 'bg-slate-900 text-white dark:bg-lime-500 dark:text-slate-950 border-transparent'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {s === 'Hard' ? 'Pista Dura' : s === 'Clay' ? 'Tierra Batida' : 'Césped'}
                </button>
              ))}
            </div>
          </div>

          {/* Simulation Output Card */}
          <div className="mt-4 p-4 rounded-2xl bg-lime-500/10 border border-lime-500/30 text-slate-900 dark:text-white">
            <div className="flex items-center space-x-2 text-xs text-lime-600 dark:text-lime-400 font-bold mb-2 uppercase">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Resultado del Modelo Supervisado:</span>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs text-slate-500 block">Ganador Proyectado:</span>
                <span className="text-lg font-black text-slate-900 dark:text-white flex items-center">
                  <Trophy className="w-4 h-4 text-lime-500 mr-1.5" />
                  {simWinner.name}
                </span>
                <span className="text-[11px] text-slate-500">
                  Sets estimados: {simulatedPrediction.expectedSets}
                </span>
              </div>
              <div className="text-right">
                <span className="text-2xl font-black text-lime-600 dark:text-lime-400 font-mono">
                  {simulatedPrediction.winProbability}%
                </span>
                <span className="text-[10px] text-slate-400 block uppercase font-bold">
                  Confianza: {simulatedPrediction.confidenceTier}
                </span>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-lime-500/20 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {simulatedPrediction.keyFactors[0]}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
