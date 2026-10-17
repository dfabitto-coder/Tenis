import { ModelWeights, FeedbackLogEntry } from '../types/tennis';
import { DEFAULT_MODEL_WEIGHTS } from './supervisedEngine';

export interface CalibrationBackupData {
  app: string;
  version: string;
  exportedAt: string;
  accuracyRate: number;
  totalEvaluated: number;
  modelWeights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
}

export function exportCalibrationJSON(
  weights: ModelWeights,
  feedbackLogs: FeedbackLogEntry[],
  accuracyRate: number
): void {
  const payload: CalibrationBackupData = {
    app: 'AcePredict AI Tennis',
    version: '2.5',
    exportedAt: new Date().toISOString(),
    accuracyRate,
    totalEvaluated: feedbackLogs.length,
    modelWeights: weights,
    feedbackLogs,
  };

  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
  const downloadAnchor = document.createElement('a');
  const today = new Date().toISOString().split('T')[0];
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `acepredict_calibracion_${today}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

export function parseCalibrationJSON(jsonText: string): {
  success: boolean;
  weights?: ModelWeights;
  logs?: FeedbackLogEntry[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonText);

    // Validate weights object or provide robust defaults
    const rawWeights = parsed.modelWeights || parsed.weights;
    if (!rawWeights || typeof rawWeights !== 'object') {
      return {
        success: false,
        error: 'El archivo no contiene un vector de pesos de calibración válido.',
      };
    }

    const validatedWeights: ModelWeights = {
      surfaceElo: typeof rawWeights.surfaceElo === 'number' ? rawWeights.surfaceElo : DEFAULT_MODEL_WEIGHTS.surfaceElo,
      surfaceH2H: typeof rawWeights.surfaceH2H === 'number' ? rawWeights.surfaceH2H : DEFAULT_MODEL_WEIGHTS.surfaceH2H,
      fatigueRest: typeof rawWeights.fatigueRest === 'number' ? rawWeights.fatigueRest : DEFAULT_MODEL_WEIGHTS.fatigueRest,
      breakPointClutch: typeof rawWeights.breakPointClutch === 'number' ? rawWeights.breakPointClutch : DEFAULT_MODEL_WEIGHTS.breakPointClutch,
      returnPressure: typeof rawWeights.returnPressure === 'number' ? rawWeights.returnPressure : DEFAULT_MODEL_WEIGHTS.returnPressure,
      serveMetrics: typeof rawWeights.serveMetrics === 'number' ? rawWeights.serveMetrics : DEFAULT_MODEL_WEIGHTS.serveMetrics,
      surfaceWinRate: typeof rawWeights.surfaceWinRate === 'number' ? rawWeights.surfaceWinRate : DEFAULT_MODEL_WEIGHTS.surfaceWinRate,
      ranking: typeof rawWeights.ranking === 'number' ? rawWeights.ranking : DEFAULT_MODEL_WEIGHTS.ranking,
      restDays: typeof rawWeights.restDays === 'number' ? rawWeights.restDays : DEFAULT_MODEL_WEIGHTS.restDays,
      recentForm: typeof rawWeights.recentForm === 'number' ? rawWeights.recentForm : DEFAULT_MODEL_WEIGHTS.recentForm,
      weatherSensitivity: typeof rawWeights.weatherSensitivity === 'number' ? rawWeights.weatherSensitivity : DEFAULT_MODEL_WEIGHTS.weatherSensitivity,
      handMatchup: typeof rawWeights.handMatchup === 'number' ? rawWeights.handMatchup : DEFAULT_MODEL_WEIGHTS.handMatchup,
      liveMomentum: typeof rawWeights.liveMomentum === 'number' ? rawWeights.liveMomentum : DEFAULT_MODEL_WEIGHTS.liveMomentum,
      courtPace: typeof rawWeights.courtPace === 'number' ? rawWeights.courtPace : DEFAULT_MODEL_WEIGHTS.courtPace,
      tournamentStakes: typeof rawWeights.tournamentStakes === 'number' ? rawWeights.tournamentStakes : DEFAULT_MODEL_WEIGHTS.tournamentStakes,
      learningRate: typeof rawWeights.learningRate === 'number' ? rawWeights.learningRate : 0.05,
      iterationsCount: typeof rawWeights.iterationsCount === 'number' ? rawWeights.iterationsCount : (parsed.feedbackLogs?.length || 0),
      lastUpdated: rawWeights.lastUpdated || new Date().toISOString(),
    };

    const rawLogs = parsed.feedbackLogs || parsed.logs;
    const validatedLogs: FeedbackLogEntry[] = Array.isArray(rawLogs)
      ? rawLogs.filter((l: any) => l && typeof l === 'object' && l.outcome)
      : [];

    return {
      success: true,
      weights: validatedWeights,
      logs: validatedLogs,
    };
  } catch (err: any) {
    return {
      success: false,
      error: `Error al interpretar el JSON: ${err.message || 'Formato inválido'}`,
    };
  }
}
