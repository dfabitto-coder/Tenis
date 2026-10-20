import { initializeApp, getApps } from 'firebase/app';
import { getFirestore, doc, getDoc, setDoc } from 'firebase/firestore';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import { FeedbackLogEntry } from '../types/tennis.js';
import {
  FIRESTORE_DATABASE_ID,
  UserSyncProfile,
  normalizeSyncKey,
  syncKeyToDocId,
} from './firebaseTypes.js';

export interface FirebaseClientConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

export const DEFAULT_CLIENT_CONFIG: FirebaseClientConfig = {
  apiKey: 'AIzaSyCTw00sTUPXDzkbrqbzZwvIwAL_Xr9gpog',
  projectId: 'gen-lang-client-0963482252',
  authDomain: 'gen-lang-client-0963482252.firebaseapp.com',
  storageBucket: 'gen-lang-client-0963482252.firebasestorage.app',
  messagingSenderId: '438958111507',
  appId: '1:438958111507:web:fdc58253004bf814f1f8e6',
  firestoreDatabaseId: FIRESTORE_DATABASE_ID,
};

let cachedClientFirestore: any = null;

export function getClientConfig(): FirebaseClientConfig {
  const env: Record<string, any> = typeof process !== 'undefined' && process.env ? process.env : {};
  let viteEnv: Record<string, any> = {};
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
      viteEnv = (import.meta as any).env;
    }
  } catch {}

  const apiKey =
    viteEnv.VITE_FIREBASE_API_KEY ||
    env.VITE_FIREBASE_API_KEY ||
    env.FIREBASE_API_KEY ||
    DEFAULT_CLIENT_CONFIG.apiKey;
  const projectId =
    viteEnv.VITE_FIREBASE_PROJECT_ID ||
    env.VITE_FIREBASE_PROJECT_ID ||
    env.FIREBASE_PROJECT_ID ||
    DEFAULT_CLIENT_CONFIG.projectId;

  return {
    apiKey: String(apiKey || '').trim(),
    projectId: String(projectId || '').trim(),
    authDomain: viteEnv.VITE_FIREBASE_AUTH_DOMAIN || env.FIREBASE_AUTH_DOMAIN || DEFAULT_CLIENT_CONFIG.authDomain,
    storageBucket: viteEnv.VITE_FIREBASE_STORAGE_BUCKET || env.FIREBASE_STORAGE_BUCKET || DEFAULT_CLIENT_CONFIG.storageBucket,
    messagingSenderId: viteEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || env.FIREBASE_MESSAGING_SENDER_ID || DEFAULT_CLIENT_CONFIG.messagingSenderId,
    appId: viteEnv.VITE_FIREBASE_APP_ID || env.FIREBASE_APP_ID || DEFAULT_CLIENT_CONFIG.appId,
    firestoreDatabaseId: viteEnv.VITE_FIREBASE_DATABASE_ID || env.FIREBASE_DATABASE_ID || DEFAULT_CLIENT_CONFIG.firestoreDatabaseId,
  };
}

export function getClientFirestore(): any {
  if (cachedClientFirestore) return cachedClientFirestore;

  const config = getClientConfig();
  const apps = getApps();
  const app = apps.length === 0 ? initializeApp(config as any) : apps[0];
  const databaseId = config.firestoreDatabaseId || FIRESTORE_DATABASE_ID;
  cachedClientFirestore = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  return cachedClientFirestore;
}

export async function saveProfileToFirebase(profile: UserSyncProfile): Promise<boolean> {
  const syncKey = normalizeSyncKey(profile.syncKey);
  if (!syncKey) return false;

  const docId = syncKeyToDocId(syncKey);
  const now = new Date().toISOString();

  try {
    const db = getClientFirestore();
    const docRef = doc(db, 'user_sync_profiles', docId);
    const snap = await getDoc(docRef);
    const existing = snap.exists() ? snap.data() : null;

    let finalLogs = profile.feedbackLogs || [];
    let finalFeedbacks = profile.matchFeedbacks || {};
    let finalWeights = profile.weights || DEFAULT_MODEL_WEIGHTS;

    if (existing) {
      const logsMap = new Map<string, FeedbackLogEntry>();
      ((existing as any).feedbackLogs || []).forEach((l: FeedbackLogEntry) => {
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
        ...((existing as any).matchFeedbacks || {}),
        ...(profile.matchFeedbacks || {}),
      };
      const existingIter = (existing as any).weights?.iterationsCount || 0;
      const incomingIter = profile.weights?.iterationsCount || 0;
      if (incomingIter >= existingIter) {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(profile.weights || {}) };
      } else {
        finalWeights = { ...DEFAULT_MODEL_WEIGHTS, ...((existing as any).weights || {}) };
      }
    }

    const payload = {
      syncKey,
      docId,
      weights: finalWeights,
      feedbackLogs: finalLogs,
      matchFeedbacks: finalFeedbacks,
      pushSettings: profile.pushSettings || (existing as any)?.pushSettings || {},
      bankroll: typeof profile.bankroll === 'number' ? profile.bankroll : ((existing as any)?.bankroll ?? 1000),
      riskSettings: profile.riskSettings || (existing as any)?.riskSettings || {},
      semaphoreThresholds: profile.semaphoreThresholds || (existing as any)?.semaphoreThresholds || {},
      lastSyncedAt: now,
      updatedAt: now,
      createdAt: (existing as any)?.createdAt || now,
    };

    await setDoc(docRef, payload, { merge: true });
    return true;
  } catch (err: any) {
    console.error('[Firebase Client] Error guardando perfil:', err?.message || err);
    return false;
  }
}

export async function loadProfileFromFirebase(syncKey: string): Promise<UserSyncProfile | null> {
  const key = normalizeSyncKey(syncKey);
  if (!key) return null;

  const docId = syncKeyToDocId(key);

  try {
    const db = getClientFirestore();
    const docRef = doc(db, 'user_sync_profiles', docId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as any;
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
    console.warn('[Firebase Client] Error cargando perfil:', err?.message || err);
  }

  return null;
}
