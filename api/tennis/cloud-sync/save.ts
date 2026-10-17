import fs from 'fs';
import path from 'path';
import { DEFAULT_MODEL_WEIGHTS } from '../../../src/utils/supervisedEngine';

let globalMemoryDB: Record<string, any> = {};

function getDB(): Record<string, any> {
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

function saveDB(db: Record<string, any>) {
  globalMemoryDB = db;
  const raw = JSON.stringify(db, null, 2);

  // 1. Write to /tmp (always writable on serverless lambda)
  try {
    fs.writeFileSync(path.join('/tmp', 'cloud_sync_db.json'), raw, 'utf-8');
    fs.writeFileSync(path.join('/tmp', 'cloud_sync_db.backup.json'), raw, 'utf-8');
  } catch (e) {}

  // 2. Write to process.cwd() if writable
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
    const { syncKey, weights, feedbackLogs, matchFeedbacks, pushSettings } = req.body || {};
    if (!syncKey) {
      return res.status(400).json({ error: 'Falta identificador o correo para sincronizar.' });
    }

    const key = String(syncKey).trim().toLowerCase();
    const db = getDB();
    const now = new Date().toISOString();

    const existingRecord = db[key] || {};
    const existingLogs: any[] = Array.isArray(existingRecord.feedbackLogs) ? existingRecord.feedbackLogs : [];
    const incomingLogs: any[] = Array.isArray(feedbackLogs) ? feedbackLogs : [];

    // Merge logs without losing any past history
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
      pushSettings: pushSettings || existingRecord.pushSettings,
      lastSyncedAt: now,
      createdAt: existingRecord.createdAt || now,
    };

    saveDB(db);

    return res.status(200).json({
      success: true,
      message: 'Configuración y aprendizaje guardados con éxito.',
      syncKey: key,
      syncedAt: now,
      totalLogs: mergedLogs.length,
      weights: safeWeights,
    });
  } catch (e: any) {
    return res.status(500).json({ error: 'Error en sincronización', message: e?.message });
  }
}
