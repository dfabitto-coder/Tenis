import fs from 'fs';
import path from 'path';
import { DEFAULT_MODEL_WEIGHTS } from '../../../src/utils/supervisedEngine.js';
import {
  isUpstashConfigured,
  loadProfileFromUpstash,
  normalizeSyncKey,
} from '../../../src/services/upstashService.js';

let globalMemoryDB: Record<string, any> = {};

function getLocalDB(): Record<string, any> {
  let db: Record<string, any> = {};

  const repoPaths = [
    path.join(process.cwd(), 'cloud_sync_db.json'),
    path.join(process.cwd(), 'cloud_sync_db.backup.json'),
    path.join(__dirname, '..', '..', '..', 'cloud_sync_db.json'),
    path.join(__dirname, '..', '..', '..', '..', 'cloud_sync_db.json'),
  ];
  for (const p of repoPaths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          db = { ...db, ...parsed };
        }
      }
    } catch (e) {}
  }

  const tmpPaths = [
    path.join('/tmp', 'cloud_sync_db.json'),
    path.join('/tmp', 'cloud_sync_db.backup.json'),
  ];
  for (const p of tmpPaths) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          db = { ...db, ...parsed };
        }
      }
    } catch (e) {}
  }

  db = { ...db, ...globalMemoryDB };
  return db;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const rawKey =
    req.query?.syncKey ||
    req.body?.syncKey ||
    req.query?.email ||
    req.body?.email ||
    '';

  if (!rawKey || typeof rawKey !== 'string') {
    return res.status(400).json({ error: 'Falta parámetro syncKey' });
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

        return res.status(200).json({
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
          totalLogs: (upstashProfile.feedbackLogs || []).length,
          message: `Perfil recuperado con éxito desde Upstash Redis: ${(upstashProfile.feedbackLogs || []).length} partidos validados e iteración #${safeWeights.iterationsCount || 0}.`,
        });
      }
    } catch (err) {
      console.warn('[Vercel Load] Error leyendo de Upstash Redis, recurriendo a local:', err);
    }
  }

  // 2. Fallback to local file / repository db
  const db = getLocalDB();

  let record = db[key];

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

  if (!record) {
    const now = new Date().toISOString();
    return res.status(200).json({
      success: true,
      exists: false,
      isNew: true,
      storage: isUpstashConfigured() ? 'upstash' : 'local_file',
      weights: DEFAULT_MODEL_WEIGHTS,
      feedbackLogs: [],
      matchFeedbacks: {},
      syncedAt: now,
      totalLogs: 0,
      message: `Perfil nuevo creado con éxito para ${key}.`,
    });
  }

  const safeWeights = {
    ...DEFAULT_MODEL_WEIGHTS,
    ...(record.weights || {}),
  };

  return res.status(200).json({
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
    syncedAt: record.lastSyncedAt || record.syncedAt || new Date().toISOString(),
    totalLogs: record.feedbackLogs?.length || 0,
    message: `Perfil recuperado con éxito: ${record.feedbackLogs?.length || 0} partidos validados e iteración #${safeWeights.iterationsCount || 0}.`,
  });
}