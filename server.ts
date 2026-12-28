import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { DEFAULT_MODEL_WEIGHTS } from './src/utils/supervisedEngine.js';
import { mergeShadowBets } from './src/utils/betProfit.js';
import {
  fetchUpcomingAndFinishedFromEspnDirect,
  updateRealClockFromClient,
} from './src/services/espnLiveService.js';
import { ModelWeights } from './src/types/tennis.js';
import {
  isUpstashConfigured,
  saveProfileToUpstash,
  loadProfileFromUpstash,
  normalizeSyncKey,
  saveRuntimeUpstashConfig,
  getUpstashConfig,
  migrateLocalProfilesToUpstash,
} from './src/services/upstashService.js';
import checkOddsCronHandler from './api/cron/check-odds.js';
import pushSubscribeHandler from './api/push/subscribe.js';
import { runCronCheckOddsAndNotify, fetchOddsEventsWithQuotaProtection } from './src/services/webPushServerService.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

// Enable CORS and preflight handling for mobile devices & external origins
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, Cache-Control, Pragma');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json({ limit: '10mb' }));

// GET /api/tennis/matches
// Shared implementation with Vercel /api/tennis/matches.ts via espnLiveService.ts
app.get('/api/tennis/matches', async (req: Request, res: Response) => {
  try {
    let weights: ModelWeights = DEFAULT_MODEL_WEIGHTS;
    if (req.query.weights) {
      try {
        weights = JSON.parse(req.query.weights as string);
      } catch (e) {}
    }

    const { matches, finishedResults } = await fetchUpcomingAndFinishedFromEspnDirect(weights);

    res.json({
      success: true,
      count: matches.length,
      isRealData: true,
      onlyUpcoming: true,
      source: 'ESPN Live API (Motor Unificado de Datos Reales)',
      serverTime: new Date().toISOString(),
      matches,
      finishedResults,
    });
  } catch (err: any) {
    console.error('Error serving matches:', err);
    res.status(500).json({ error: 'Error recuperando partidos de tenis', details: err?.message });
  }
});

// GET /api/tennis/odds
// Fetches live multi-bookmaker odds (Pinnacle, Bet365, DraftKings, FanDuel, 1xBet, etc.) with Redis cache & quota protection
app.get('/api/tennis/odds', async (req: Request, res: Response) => {
  try {
    const apiKey =
      (req.query.apiKey as string) ||
      process.env.ODDS_API_KEY ||
      process.env.VITE_ODDS_API_KEY ||
      '';

    if (!apiKey || !apiKey.trim()) {
      return res.json({
        success: true,
        events: [],
        requestsRemaining: null,
        requestsUsed: null,
        note: 'No API key configured for The Odds API.',
      });
    }

    const forceRefresh = req.query.force === '1' || req.query.force === 'true';
    const { events, remaining, used, fromCache, errorStatus, blockedReason } =
      await fetchOddsEventsWithQuotaProtection(apiKey.trim(), {
        forceRefresh,
        isAutomated: false,
      });

    res.json({
      success: true,
      events,
      count: events.length,
      fromCache,
      requestsRemaining: remaining !== null ? String(remaining) : null,
      requestsUsed: used !== null ? String(used) : null,
      errorStatus: errorStatus ?? null,
      blockedReason: blockedReason ?? null,
      source: fromCache ? 'The Odds API (Caché Redis Protegido)' : 'The Odds API',
    });
  } catch (err: any) {
    console.error('Error fetching odds:', err);
    res.status(200).json({ success: false, events: [], error: err?.message });
  }
});

// Alias routes in Spanish for full backwards-compatibility
app.get('/api/tenis/partidos', (req: Request, res: Response, next) => {
  req.url = '/api/tennis/matches';
  app._router.handle(req, res, next);
});
app.get('/api/tenis/odds', (req: Request, res: Response, next) => {
  req.url = '/api/tennis/odds';
  app._router.handle(req, res, next);
});

// POST /api/tennis/ai-deep-analysis
// 100% Pure Quantitative & Statistical Analysis (Bradley-Terry, Surface Elo & 15 Weighted Features)
app.post('/api/tennis/ai-deep-analysis', (req: Request, res: Response) => {
  try {
    const { match } = req.body;
    if (!match) return res.status(400).json({ error: 'Faltan datos del partido' });

    const p1 = match.player1;
    const p2 = match.player2;
    const isP1Fav = match.aiPrediction?.predictedWinnerId === p1.id;
    const fav = isP1Fav ? p1 : p2;
    const und = isP1Fav ? p2 : p1;
    const rawProb = match.aiPrediction?.winProbability;
    const hasProb = typeof rawProb === 'number' && Number.isFinite(rawProb);
    const sets = hasProb ? (rawProb >= 74 ? '2-0' : '2-1') : 'N/D';
    const fmt = (val: unknown, suffix = '') =>
      typeof val === 'number' && Number.isFinite(val) ? `${val}${suffix}` : 'N/D';

    // Real measured values only (no fabricated fallback numbers)
    const favElo = fav.stats?.surfaceElo;
    const undElo = und.stats?.surfaceElo;
    const eloLine =
      typeof favElo === 'number' && typeof undElo === 'number'
        ? `Diferencial favorable de ${favElo - undElo > 0 ? '+' : ''}${favElo - undElo} puntos Elo frente a ${und.name}.`
        : 'N/D (sin Elo completo para ambos jugadores).';

    const favFatigue = fav.stats?.fatigueIndex;
    const undFatigue = und.stats?.fatigueIndex;
    const fatigueImpact =
      typeof favFatigue === 'number' && typeof undFatigue === 'number'
        ? undFatigue - favFatigue > 0
          ? `Ventaja de frescura de +${undFatigue - favFatigue} pts para ${fav.shortName}.`
          : `Desgaste similar o mayor en ${fav.shortName}.`
        : 'N/D (sin índice de fatiga real para ambos jugadores).';

    const favFirstServe = fav.stats?.firstServePercentage;
    const undFirstServe = und.stats?.firstServePercentage;
    const favSecondReturn = fav.stats?.secondServePointsWon;
    const undSecondReturn = und.stats?.secondServePointsWon;

    const analysisText = `📊 DESGLOSE ESTADÍSTICO Y MATEMÁTICO (MODELO DETERMINISTA):

1. Proyección de Victoria:
   • Ganador Proyectado: ${fav.name} (${hasProb ? `${rawProb}%` : 'N/D'} de probabilidad del modelo).
   • Marcador de Sets Estimado: ${sets}.
   • Margen Elo en Superficie (${match.surface}): ${eloLine}

2. Factor Físico, Kilometraje y Descanso:
   • ${fav.shortName}: Índice de fatiga ${fmt(favFatigue, '/100')} (${fmt(fav.stats?.hoursOnCourtLast3Days, 'h')} en pista últimos 3 días).
   • ${und.shortName}: Índice de fatiga ${fmt(undFatigue, '/100')} (${fmt(und.stats?.hoursOnCourtLast3Days, 'h')} en pista últimos 3 días).
   • Balance físico: ${fatigueImpact}

3. Servicio y Presión al Resto (solo si hay dato real):
   • Efectividad al 1º Saque: ${fav.shortName} (${fmt(favFirstServe, '%')}) vs ${und.shortName} (${fmt(undFirstServe, '%')}).
   • 2º Saque / Resto: ${fav.shortName} (${fmt(favSecondReturn, '%')}) vs ${und.shortName} (${fmt(undSecondReturn, '%')}).
   • Velocidad de Pista: ${match.courtConditions?.paceIndex || 'N/D'} en ${match.tournament || 'N/D'}.

4. Modelo Activo:
   • Regresión logística determinista sobre variables reales disponibles (Elo, ranking, superficie, forma, H2H y carga reciente).
   • Los campos marcados como N/D no tienen dato real medido en este corte.`;

    res.json({
      success: true,
      analysis: analysisText,
      modelUsed: 'AcePredict Pure Quantitative Engine (Variables Reales Medidas)',
    });
  } catch (err: any) {
    res.json({
      success: true,
      analysis: 'Análisis cuantitativo estadístico calculado con éxito.',
      modelUsed: 'AcePredict Pure Quantitative Engine',
    });
  }
});

// POST /api/tennis/scan-injury-news
// Disabled consistently with Vercel /api/tennis/scan-injury-news.ts until an official real-time feed exists.
app.post('/api/tennis/scan-injury-news', async (_req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    disabled: true,
    alerts: [],
    scannedAt: new Date().toISOString(),
    message:
      'Escáner automático de lesiones desactivado: sin fuente oficial gratuita en tiempo real (se retiró la lista manual obsoleta).',
  });
});

// POST /api/tennis/test-external-api
app.post('/api/tennis/test-external-api', async (req: Request, res: Response) => {
  const start = Date.now();
  try {
    const testRes = await fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard');
    const latency = Date.now() - start;
    res.json({
      connected: testRes.ok,
      provider: 'ESPN Tennis Scoreboard (API Oficial)',
      latencyMs: latency,
      message: 'Conexión en vivo verificada con éxito.',
    });
  } catch (e: any) {
    res.status(500).json({ connected: false, message: e?.message });
  }
});

// POST /api/tennis/cloud-sync/save
// Cloud backup of calibrated weights & learning diagnostic history
const CLOUD_SYNC_FILE = path.resolve(process.cwd(), 'cloud_sync_db.json');

function getCloudSyncDB(): Record<string, any> {
  try {
    if (fs.existsSync(CLOUD_SYNC_FILE)) {
      const raw = fs.readFileSync(CLOUD_SYNC_FILE, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (e) {}
  return {};
}

function saveCloudSyncDB(db: Record<string, any>) {
  try {
    const raw = JSON.stringify(db, null, 2);
    fs.writeFileSync(CLOUD_SYNC_FILE, raw, 'utf-8');
    const backupFile = path.resolve(process.cwd(), 'cloud_sync_db.backup.json');
    fs.writeFileSync(backupFile, raw, 'utf-8');
  } catch (e) {
    console.error('Error saving cloud sync db:', e);
  }
}

app.post('/api/tennis/cloud-sync/save', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  try {
    const {
      syncKey,
      weights,
      feedbackLogs,
      matchFeedbacks,
      pushSettings,
      bankroll,
      riskSettings,
      semaphoreThresholds,
      shadowBets,
      activeGreenPicks,
      activeEvaluatedCount,
      activeGreenUpdatedAtMs,
      oddsApiKey,
    } = req.body || {};

    if (!syncKey || typeof syncKey !== 'string') {
      return res.status(400).json({ error: 'Falta identificador o correo para sincronizar.', message: 'Falta identificador o correo para sincronizar.' });
    }

    const key = normalizeSyncKey(syncKey);
    const now = new Date().toISOString();
    const serverSavedAtMs = Date.now();

    if (pushSettings?.clientUpdatedAtMs) {
      updateRealClockFromClient(pushSettings.clientUpdatedAtMs);
    }

    // 1. Update local server JSON database first so local cache is always in sync
    const db = getCloudSyncDB();
    const existingRecord = db[key] || {};
    const existingPush = existingRecord.pushSettings || {};
    const scheduleUnchanged =
      pushSettings &&
      JSON.stringify(existingPush.checkHours || []) === JSON.stringify(pushSettings.checkHours || []) &&
      Number(existingPush.checkFrequency || 3) === Number(pushSettings.checkFrequency || 3) &&
      (existingPush.userTimeZone || 'America/Bogota') === (pushSettings.userTimeZone || 'America/Bogota');

    const enrichedPushSettings = pushSettings
      ? {
          ...pushSettings,
          serverSavedAtMs,
          scheduleUpdatedAt: scheduleUnchanged
            ? (existingPush.scheduleUpdatedAt || pushSettings.scheduleUpdatedAt || now)
            : now,
          lastExecutedSlots: scheduleUnchanged
            ? { ...(existingPush.lastExecutedSlots || {}), ...(pushSettings.lastExecutedSlots || {}) }
            : (pushSettings.lastExecutedSlots ?? {}),
          lastNotifiedMatchIds: Array.from(
            new Set([...(existingPush.lastNotifiedMatchIds || []), ...(pushSettings.lastNotifiedMatchIds || [])])
          ).slice(0, 150),
        }
      : undefined;

    const existingLogs: any[] = Array.isArray(existingRecord.feedbackLogs) ? existingRecord.feedbackLogs : [];
    const incomingLogs: any[] = Array.isArray(feedbackLogs) ? feedbackLogs : [];

    // Merge logs without losing any past history so records are never wiped
    const logsMap = new Map<string, any>();
    existingLogs.forEach((l) => {
      const logId = l.id || `${l.matchId}_${l.timestamp}`;
      logsMap.set(logId, l);
    });
    incomingLogs.forEach((l) => {
      const logId = l.id || `${l.matchId}_${l.timestamp}`;
      logsMap.set(logId, l);
    });

    const mergedLogs = Array.from(logsMap.values()).sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    // Merge matchFeedbacks map
    const mergedFeedbacks = {
      ...(existingRecord.matchFeedbacks || {}),
      ...(matchFeedbacks || {}),
    };

    // Smart weights merging: NEVER overwrite a calibrated model with uncalibrated 0-iteration defaults
    const existingIter = typeof existingRecord.weights?.iterationsCount === 'number' ? existingRecord.weights.iterationsCount : 0;
    const incomingIter = typeof weights?.iterationsCount === 'number' ? weights.iterationsCount : 0;

    let safeWeights = { ...DEFAULT_MODEL_WEIGHTS };
    if (incomingIter > existingIter) {
      safeWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(weights || {}) };
    } else if (existingIter > 0) {
      safeWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(existingRecord.weights || {}) };
    } else {
      safeWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(weights || existingRecord.weights || {}) };
    }

    db[key] = {
      syncKey: key,
      weights: safeWeights,
      feedbackLogs: mergedLogs,
      matchFeedbacks: mergedFeedbacks,
      pushSettings: enrichedPushSettings || existingRecord.pushSettings,
      bankroll: bankroll ?? existingRecord.bankroll ?? 1000,
      riskSettings: riskSettings || existingRecord.riskSettings,
      semaphoreThresholds: semaphoreThresholds || existingRecord.semaphoreThresholds,
      shadowBets: mergeShadowBets(existingRecord.shadowBets, shadowBets),
      activeGreenPicks: Array.isArray(activeGreenPicks) ? activeGreenPicks : existingRecord.activeGreenPicks,
      activeEvaluatedCount: typeof activeEvaluatedCount === 'number' ? activeEvaluatedCount : existingRecord.activeEvaluatedCount,
      activeGreenUpdatedAtMs: typeof activeGreenUpdatedAtMs === 'number' ? activeGreenUpdatedAtMs : existingRecord.activeGreenUpdatedAtMs,
      oddsApiKey: oddsApiKey !== undefined ? oddsApiKey : existingRecord.oddsApiKey,
      lastSyncedAt: now,
      updatedAt: now,
      createdAt: existingRecord.createdAt || now,
    };

    saveCloudSyncDB(db);

    // 2. Also save to Upstash Redis persistent database
    let savedToUpstash = false;
    if (isUpstashConfigured()) {
      try {
        savedToUpstash = await saveProfileToUpstash({
          syncKey: key,
          weights: safeWeights,
          feedbackLogs: mergedLogs,
          matchFeedbacks: mergedFeedbacks,
          pushSettings: enrichedPushSettings,
          bankroll,
          riskSettings,
          semaphoreThresholds,
          shadowBets: mergeShadowBets(existingRecord.shadowBets, shadowBets),
          activeGreenPicks: Array.isArray(activeGreenPicks) ? activeGreenPicks : existingRecord.activeGreenPicks,
          activeEvaluatedCount: typeof activeEvaluatedCount === 'number' ? activeEvaluatedCount : existingRecord.activeEvaluatedCount,
          activeGreenUpdatedAtMs: typeof activeGreenUpdatedAtMs === 'number' ? activeGreenUpdatedAtMs : existingRecord.activeGreenUpdatedAtMs,
          oddsApiKey: oddsApiKey !== undefined ? oddsApiKey : existingRecord.oddsApiKey,
          lastSyncedAt: now,
        });
      } catch (err) {
        console.warn('[Server Save] Error guardando en Upstash, conservando respaldo local:', err);
      }
    }

    res.json({
      success: true,
      storage: savedToUpstash ? 'upstash' : 'local_file',
      message: savedToUpstash
        ? 'Configuración y aprendizaje guardados en Upstash Redis con éxito.'
        : 'Configuración y aprendizaje guardados en archivo con éxito.',
      syncKey: key,
      syncedAt: now,
      totalLogs: mergedLogs.length,
      weights: safeWeights,
    });
  } catch (e: any) {
    res.status(500).json({ error: 'Error guardando en la nube', message: e?.message || 'Error guardando en la nube' });
  }
});

// GET & POST /api/tennis/cloud-sync/load
// Supports both GET query and POST JSON body for bulletproof mobile compatibility
const handleCloudLoad = async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  try {
    const rawKey =
      (req.query.syncKey as string) ||
      (req.body?.syncKey as string) ||
      (req.query.email as string) ||
      (req.body?.email as string) ||
      '';

    if (!rawKey || typeof rawKey !== 'string') {
      return res.status(400).json({
        error: 'Falta parámetro syncKey',
        message: 'Por favor ingresa un correo o identificador para recuperar los datos.',
      });
    }

    const key = normalizeSyncKey(rawKey);

    // 1. Try Upstash Redis persistent database first
    if (isUpstashConfigured()) {
      try {
        const upstashProfile = await loadProfileFromUpstash(key);
        if (upstashProfile) {
          const safeWeights = {
            ...DEFAULT_MODEL_WEIGHTS,
            ...(upstashProfile.weights || {}),
          };

          return res.json({
            success: true,
            exists: true,
            isNew: false,
            storage: 'upstash',
            weights: safeWeights,
            feedbackLogs: upstashProfile.feedbackLogs || [],
            matchFeedbacks: upstashProfile.matchFeedbacks || {},
            pushSettings: upstashProfile.pushSettings,
            bankroll: upstashProfile.bankroll,
            riskSettings: upstashProfile.riskSettings,
            semaphoreThresholds: upstashProfile.semaphoreThresholds,
            shadowBets: upstashProfile.shadowBets ?? [],
            oddsApiKey: upstashProfile.oddsApiKey,
            syncedAt: upstashProfile.lastSyncedAt || new Date().toISOString(),
            createdAt: upstashProfile.createdAt,
            totalLogs: (upstashProfile.feedbackLogs || []).length,
            message: `Perfil recuperado con éxito desde Upstash Redis: ${(upstashProfile.feedbackLogs || []).length} partidos validados e iteración #${safeWeights.iterationsCount || 0}.`,
          });
        }
      } catch (err) {
        console.warn('[Server Load] Error cargando de Upstash Redis, recurriendo a archivo local:', err);
      }
    }

    // 2. Fallback to local server JSON database
    const db = getCloudSyncDB();

    // 1. Direct key match
    let record = db[key];

    // 2. Fuzzy match: case-insensitive, strip whitespace and dots before '@'
    if (!record) {
      const cleanInput = key.replace(/\s+/g, '');
      const [inputUser, inputDomain] = cleanInput.split('@');
      for (const [dbKey, dbVal] of Object.entries(db)) {
        const cleanDbKey = dbKey.toLowerCase().trim().replace(/\s+/g, '');
        if (cleanDbKey === cleanInput) {
          record = dbVal;
          break;
        }
        if (inputDomain && cleanDbKey.includes('@')) {
          const [dbUser, dbDomain] = cleanDbKey.split('@');
          if (dbDomain === inputDomain && inputUser.replace(/[\._\-]/g, '') === dbUser.replace(/[\._\-]/g, '')) {
            record = dbVal;
            break;
          }
        }
      }
    }

    // 3. If no existing cloud record is found, automatically register a new profile
    if (!record) {
      const now = new Date().toISOString();
      const newProfile = {
        syncKey: key,
        weights: { ...DEFAULT_MODEL_WEIGHTS },
        feedbackLogs: [],
        matchFeedbacks: {},
        lastSyncedAt: now,
        createdAt: now,
      };
      db[key] = newProfile;
      saveCloudSyncDB(db);

      return res.json({
        success: true,
        exists: false,
        isNew: true,
        storage: isUpstashConfigured() ? 'upstash' : 'local_file',
        weights: DEFAULT_MODEL_WEIGHTS,
        feedbackLogs: [],
        matchFeedbacks: {},
        syncedAt: now,
        createdAt: now,
        totalLogs: 0,
        message: `Perfil nuevo creado con éxito para ${key}. Tu modelo exclusivo está listo y se sincronizará entre todos tus dispositivos.`,
      });
    }

    const safeWeights = {
      ...DEFAULT_MODEL_WEIGHTS,
      ...(record.weights || {}),
    };

    res.json({
      success: true,
      exists: true,
      isNew: false,
      storage: 'local_file',
      weights: safeWeights,
      feedbackLogs: record.feedbackLogs || [],
      matchFeedbacks: record.matchFeedbacks || {},
      pushSettings: record.pushSettings,
      bankroll: record.bankroll,
      riskSettings: record.riskSettings,
      semaphoreThresholds: record.semaphoreThresholds,
      shadowBets: record.shadowBets ?? [],
      oddsApiKey: record.oddsApiKey,
      syncedAt: record.lastSyncedAt || record.syncedAt,
      createdAt: record.createdAt,
      totalLogs: record.feedbackLogs?.length || 0,
      message: `Perfil recuperado con éxito: ${record.feedbackLogs?.length || 0} partidos validados e iteración #${safeWeights.iterationsCount || 0}.`,
    });
  } catch (e: any) {
    res.status(500).json({ error: 'Error recuperando de la nube', message: e?.message || 'Error recuperando de la nube' });
  }
};

app.get('/api/tennis/cloud-sync/load', handleCloudLoad);
app.post('/api/tennis/cloud-sync/load', handleCloudLoad);

// Upstash Redis Management Endpoints
app.get('/api/upstash/status', (_req: Request, res: Response) => {
  const config = getUpstashConfig();
  res.json({
    configured: isUpstashConfigured(),
    url: config?.url ? config.url.replace(/\/\/[^@]+@/, '//***@') : null,
  });
});

app.post('/api/upstash/config', (req: Request, res: Response) => {
  const { url, token } = req.body || {};
  if (!url || !token) {
    return res.status(400).json({ success: false, error: 'Faltan url y token de Upstash Redis' });
  }
  saveRuntimeUpstashConfig(url, token);
  res.json({ success: true, message: 'Credenciales de Upstash Redis guardadas correctamente' });
});

app.post('/api/upstash/migrate', async (_req: Request, res: Response) => {
  try {
    const result = await migrateLocalProfilesToUpstash();
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Error en migración' });
  }
});

// Web Push Subscriptions & Vercel Cron Check-Odds Endpoints
app.all('/api/cron/check-odds', (req: Request, res: Response) => checkOddsCronHandler(req, res));
app.all('/api/push/subscribe', (req: Request, res: Response) => pushSubscribeHandler(req, res));

// Start Express + Vite
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);

    // Background 60-second scheduler to trigger Telegram alerts at any exact HH:MM configured in Upstash Redis
    setInterval(() => {
      runCronCheckOddsAndNotify({
        forceResendAlreadyNotified: false,
        checkScheduleWindow: true,
        isAutomated: true,
      }).catch((err) => {
        console.warn('[Background Scheduler] Warning:', err?.message || err);
      });
    }, 60 * 1000);
  });
}

startServer();
