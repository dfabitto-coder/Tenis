import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import { FeedbackLogEntry } from '../types/tennis.js';
import {
  FIRESTORE_DATABASE_ID,
  UserSyncProfile,
  normalizeSyncKey,
  syncKeyToDocId,
} from './firebaseTypes.js';

export { normalizeSyncKey, syncKeyToDocId };

export interface FirebaseAdminCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export const DEFAULT_SERVICE_ACCOUNT: FirebaseAdminCredentials = {
  projectId: 'gen-lang-client-0963482252',
  clientEmail: 'firebase-adminsdk-fbsvc@gen-lang-client-0963482252.iam.gserviceaccount.com',
  privateKey: `-----BEGIN PRIVATE KEY-----\nMIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQDZ19R8YH/BWkbd\nRqMkCnmOvrFJ5noLxZMUuff4e6hbxxYglodGc3BDY8n6uAW3CGhRLArUmr11gMNe\nDE07zGnZ1FSi9sQdJYbqV4erJlRu99hu/8tMTGtZw1aohwFApYrUN/nUk9iqVXRA\n02Mmy7rQAQJNGM/PANkt6IiPnqa64VW/UVsiHuUtn0Wgqmlm3ZxMPrYj99lpflTX\nsXKd0BzAYyQVx22lYk+c6xUfPA3qHaC1lr7AK4XShb6EEI3QwlUKApmNQK7kPmoO\nAWXrsGyPfOxmH9HW32eY9hp/rBIVuMDGe3O2DKwA4SJ89pgeuZtrYGFUy7nhbUGa\nmVrYllS/AgMBAAECggEAAr3yAAVTSrRLSSSkG5fYV3yIzOzId8IxEWJDrmh131Bo\nkORxPxdnboYVBsGXrHWRXAccQOEvjsNBD16JXIPfcHu+zPquifu+ZP6LPEHlnc86\npC9lJsiGAh6wl6PoeiC+NVVCrK1numRpVI4aaqpp0BkqbPoA+W+wY2aiEty2XC2e\nhAayHkVVVSMxOuphFnBpBxsuTova5eII6Q3Jdet/ZCwmTbIj3t3413fRCt629oaL\nJ2aEs9XUMBfC4FXQYfZJrLtUf/24u86+qqpv/vxCmrTwlUljkLswlJwx6YotWPw8\nVvgEI8HhRXNWli7+Vj+XxhAI9t1wewe7ab8bioAtkQKBgQD0ke4RJz4/G9v+UpcN\natVCtyPgDhaeZlThN7vB5UKeuCpW5VSJrQzKUjZYf1qjImUzPLI9+xck9NrA6t3W\nYSPOZHSElx2KbSABWPPfsl+/3c9h7xfA9ukBtWPXdtIi+fVihMlLU0MWNyPo8YhJ\n2hHHynZ+7gK2oNTSTAeVRO2zfQKBgQDkBiKUyBiTeOn8HQz7eDXhjB/73KvMnRTy\n65QVsx7jMQv3GsG85L89Eoc2dWlXGRGts4HIqIhv9KYQId7trGgTZIYVDy14EFyO\nEv8LHU4mYnxjr+qhOqD1Yh4XDIwv6yQtW3wKcCdwarMc+QaMSezFZ06CidALEAEF\nnZJxvO+l6wKBgDF9rl1OQaxnqNcIQ4T1j35WrS3T7APV1WtV6erMx/RydC7tbXQG\nzsXKaTDzZJYKicwahj9ApmhWHEZZwNZ3BdXoQiPqqJGwj392TrN/1xxueF7rETV9\nQZ2U5UVeyBtH1b4//LP/f13pfpzO87NuK5bwg5Yf9/CZDzgXJpmwPyHJAoGAUdOZ\nyUZc+17iqKRMKlmjDENanuk7hXvBLsM3KupSZTkOkCg76es0bVgeyX4sxSKr42eN\nZVKFU5e5mARvmV7LIlpqe1gs+u70J8/NUlG7365r8OIKEr2VUTlaju7jx7ZcDyLL\nSnugy4ieqgD7RpCotNYzqEiILdAabcdz6/jfDu0CgYAXMSlyigLRc1p+Ciap9aIW\np0PjhNJGPNXXWWJF89z3inucYAfc5lfbg97Nlp2uftktV1E/MK1DT5QUKzdtaOMQ\nfmFF3oZpxN8COEISqg2FwJbM2GF0DSiXHTt+9hIgybhLJTVOSrb/6NOW2EHUzaBv\nAa/zqTyFUEzVxn8nJrekXQ==\n-----END PRIVATE KEY-----\n`,
};

export function getAdminCredentials(): FirebaseAdminCredentials {
  const env: Record<string, any> = typeof process !== 'undefined' && process.env ? process.env : {};

  if (env.FIREBASE_SERVICE_ACCOUNT_KEY || env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const raw = env.FIREBASE_SERVICE_ACCOUNT_KEY || env.FIREBASE_SERVICE_ACCOUNT;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed && parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch (e) {}
  }

  const projectId = env.FIREBASE_PROJECT_ID || env.GCP_PROJECT || env.GOOGLE_CLOUD_PROJECT || '';
  const clientEmail = env.FIREBASE_CLIENT_EMAIL || '';
  let privateKey = env.FIREBASE_PRIVATE_KEY || '';

  if (projectId && clientEmail && privateKey) {
    if (privateKey.includes('\\n')) {
      privateKey = privateKey.replace(/\\n/g, '\n');
    }
    privateKey = privateKey.replace(/^"|"$/g, '').trim();

    return {
      projectId: String(projectId).trim(),
      clientEmail: String(clientEmail).trim(),
      privateKey,
    };
  }

  return DEFAULT_SERVICE_ACCOUNT;
}

let cachedAdminDb: any = null;

export function getAdminFirestore(): any {
  if (cachedAdminDb) return cachedAdminDb;

  const creds = getAdminCredentials();
  const apps = getApps();
  let app: any;

  if (apps.length === 0) {
    app = initializeApp({
      credential: cert({
        projectId: creds.projectId,
        clientEmail: creds.clientEmail,
        privateKey: creds.privateKey,
      }),
    });
  } else {
    app = apps[0];
  }

  cachedAdminDb = getFirestore(app, FIRESTORE_DATABASE_ID);
  return cachedAdminDb;
}

export async function saveProfileToFirebase(profile: UserSyncProfile): Promise<boolean> {
  const syncKey = normalizeSyncKey(profile.syncKey);
  if (!syncKey) return false;

  const docId = syncKeyToDocId(syncKey);
  const now = new Date().toISOString();

  try {
    const adminDb = getAdminFirestore();
    const docRef = adminDb.collection('user_sync_profiles').doc(docId);
    const existingSnap = await docRef.get();
    const existing = existingSnap.exists ? existingSnap.data() : null;

    let finalLogs = profile.feedbackLogs || [];
    let finalFeedbacks = profile.matchFeedbacks || {};
    let finalWeights = profile.weights || DEFAULT_MODEL_WEIGHTS;

    if (existing) {
      const logsMap = new Map<string, FeedbackLogEntry>();
      (existing.feedbackLogs || []).forEach((l: FeedbackLogEntry) => {
        const id = l.id || `${l.matchId}_${l.timestamp}`;
        logsMap.set(id, l);
      });
      (profile.feedbackLogs || []).forEach((l: FeedbackLogEntry) => {
        const id = l.id || `${l.matchId}_${l.timestamp}`;
        logsMap.set(id, l);
      });
      finalLogs = Array.from(logsMap.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );

      finalFeedbacks = {
        ...(existing.matchFeedbacks || {}),
        ...(profile.matchFeedbacks || {}),
      };

      const existingIter = existing.weights?.iterationsCount || 0;
      const incomingIter = profile.weights?.iterationsCount || 0;
      if (incomingIter >= existingIter) {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(profile.weights || {}) };
      } else {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(existing.weights || {}) };
      }
    }

    const incomingPush = profile.pushSettings
      ? {
          ...(existing?.pushSettings || {}),
          ...profile.pushSettings,
          lastExecutedSlots: profile.pushSettings.lastExecutedSlots ?? {},
        }
      : existing?.pushSettings || {};

    const payload = {
      syncKey,
      docId,
      weights: finalWeights,
      feedbackLogs: finalLogs,
      matchFeedbacks: finalFeedbacks,
      pushSettings: incomingPush,
      bankroll: typeof profile.bankroll === 'number' ? profile.bankroll : (existing?.bankroll ?? 1000),
      riskSettings: profile.riskSettings || existing?.riskSettings || {},
      semaphoreThresholds: profile.semaphoreThresholds || existing?.semaphoreThresholds || {},
      lastSyncedAt: now,
      updatedAt: now,
      createdAt: existing?.createdAt || now,
    };

    await docRef.set(payload);
    return true;
  } catch (err: any) {
    console.error('[Firebase Admin] Error guardando documento:', err?.message || err);
    return false;
  }
}

export async function loadProfileFromFirebase(syncKey: string): Promise<UserSyncProfile | null> {
  const key = normalizeSyncKey(syncKey);
  if (!key) return null;

  const docId = syncKeyToDocId(key);

  try {
    const adminDb = getAdminFirestore();
    const docRef = adminDb.collection('user_sync_profiles').doc(docId);
    const snap = await docRef.get();
    if (snap.exists) {
      const data = snap.data();
      return {
        syncKey: data.syncKey || key,
        weights: data.weights || DEFAULT_MODEL_WEIGHTS,
        feedbackLogs: data.feedbackLogs || [],
        matchFeedbacks: data.matchFeedbacks || {},
        pushSettings: data.pushSettings,
        bankroll: typeof data.bankroll === 'number' ? data.bankroll : 1000,
        riskSettings: data.riskSettings,
        semaphoreThresholds: data.semaphoreThresholds,
        lastSyncedAt: data.lastSyncedAt || data.updatedAt,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }
  } catch (err: any) {
    console.error('[Firebase Admin] Error cargando perfil:', err?.message || err);
  }

  return null;
}

export function isFirebaseConfigured(): boolean {
  return true;
}
