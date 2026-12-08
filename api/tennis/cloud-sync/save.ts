import fs from 'fs';
import path from 'path';
import { DEFAULT_MODEL_WEIGHTS } from '../../../src/utils/supervisedEngine.js';
import {
  isUpstashConfigured,
  saveProfileToUpstash,
  normalizeSyncKey,
} from '../../../src/services/upstashService.js';
import { mergeShadowBets } from '../../../src/utils/betProfit.js';

let globalMemoryDB: Record<string, any> = {};

function getLocalDB(): Record<string, any> {
  let db: Record<string, any> = {};

  const paths = [
    path.join(process.cwd(), 'cloud_sync_db.json'),
    path.join(process.cwd(), 'cloud_sync_db.backup.json'),
    path.join('/tmp', 'cloud_sync_db.json'),
    path.join('/tmp', 'cloud_sync_db.backup.json'),
  ];

  for (const p of paths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          db = { ...db, ...parsed };
        }
      }
    } catch (e) {}
  }

  return { ...db, ...globalMemoryDB };
}

function saveLocalDB(db: Record<string, any>) {
  globalMemoryDB = db;
  const raw = JSON.stringify(db, null, 2);

  try {
    fs.writeFileSync(path.join('/tmp', 'cloud_sync_db.json'), raw, 'utf-8');
    fs.writeFileSync(path.join('/tmp', 'cloud_sync_db.backup.json'), raw, 'utf-8');
  } catch (e) {}

  try {
    fs.writeFileSync(path.join(process.cwd(), 'cloud_sync_db.json'), raw, 'utf-8');
  } catch (e) {}
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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

    if (!syncKey) {
      return res.status(400).json({ error: 'Falta identificador o correo para sincronizar.' });
    }

    const key = normalizeSyncKey(syncKey);
    const now = new Date().toISOString();

    // 1. Try Upstash Redis persistent database first
    if (isUpstashConfigured()) {
      try {
        const ok = await saveProfileToUpstash({
          syncKey: key,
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
          lastSyncedAt: now,
        });

        if (ok) {
          return res.status(200).json({
            success: true,
            storage: 'upstash',
            message: 'Configuración y aprendizaje guardados en Upstash Redis con éxito.',
            syncKey: key,
            syncedAt: now,
            totalLogs: (feedbackLogs || []).length,
            weights,
          });
        }
      } catch (err) {
        console.warn('[Vercel Save] Error guardando en Upstash, recurriendo a local:', err);
      }
    }

    // 2. Fallback to local serverless cache/storage
    const db = getLocalDB();
    const existingRecord = db[key] || {};
    const existingLogs: any[] = Array.isArray(existingRecord.feedbackLogs) ? existingRecord.feedbackLogs : [];
    const incomingLogs: any[] = Array.isArray(feedbackLogs) ? feedbackLogs : [];

    const logsMap = new Map<string, any>();
    existingLogs.forEach((l) => {
      const logId = l.id || `${l.matchId}_${l.timestamp}`;
      logsMap.set(logId, l);
    });
    incomingLogs.forEach((l) => {
      const logId = l.id || `${l.matchId}_${l.timestamp}`;
      logsMap.set(logId, l);
    });

    const mergedLogs = Array.from(logsMap.values()).sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const mergedFeedbacks = {
      ...(existingRecord.matchFeedbacks || {}),
      ...(matchFeedbacks || {}),
    };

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
      pushSettings: pushSettings || existingRecord.pushSettings,
      bankroll: bankroll ?? existingRecord.bankroll ?? 1000,
      riskSettings: riskSettings || existingRecord.riskSettings,
      semaphoreThresholds: semaphoreThresholds || existingRecord.semaphoreThresholds,
      shadowBets: mergeShadowBets(existingRecord.shadowBets, shadowBets),
      activeGreenPicks: Array.isArray(activeGreenPicks) ? activeGreenPicks : existingRecord.activeGreenPicks,
      activeEvaluatedCount: typeof activeEvaluatedCount === 'number' ? activeEvaluatedCount : existingRecord.activeEvaluatedCount,
      activeGreenUpdatedAtMs: typeof activeGreenUpdatedAtMs === 'number' ? activeGreenUpdatedAtMs : existingRecord.activeGreenUpdatedAtMs,
      oddsApiKey: oddsApiKey !== undefined ? oddsApiKey : existingRecord.oddsApiKey,
      lastSyncedAt: now,
      createdAt: existingRecord.createdAt || now,
    };

    saveLocalDB(db);

    return res.status(200).json({
      success: true,
      storage: 'local_file',
      message: 'Configuración y aprendizaje guardados en archivo local con éxito.',
      syncKey: key,
      syncedAt: now,
      totalLogs: mergedLogs.length,
      weights: safeWeights,
    });
  } catch (e: any) {
    return res.status(500).json({ error: 'Error en sincronización', message: e?.message });
  }
}