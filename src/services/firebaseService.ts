import { ModelWeights, FeedbackLogEntry, PushNotificationSettings } from '../types/tennis';
import { DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export interface UserSyncProfile {
  syncKey: string;
  weights: ModelWeights;
  feedbackLogs: FeedbackLogEntry[];
  matchFeedbacks?: Record<string, 'hit' | 'miss' | 'void' | 'pending'>;
  pushSettings?: PushNotificationSettings;
  bankroll?: number;
  riskSettings?: any;
  semaphoreThresholds?: any;
  lastSyncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FirebaseAdminCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface FirebaseClientConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

/**
 * Normaliza el correo / identificador de sincronización
 */
export function normalizeSyncKey(key: string): string {
  return String(key || '').trim().toLowerCase();
}

/**
 * Convierte el correo en un Document ID seguro para Firestore
 */
export function syncKeyToDocId(key: string): string {
  const normalized = normalizeSyncKey(key);
  // Reemplazar caracteres especiales no válidos o puntos por guiones bajos
  return normalized.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * Obtiene credenciales de Firebase Admin desde variables de entorno
 */
export function getFirebaseAdminCredentials(): FirebaseAdminCredentials | null {
  const env: Record<string, any> = typeof process !== 'undefined' && process.env ? process.env : {};

  // 1. JSON completo de Service Account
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
    } catch (e) {
      console.warn('[Firebase] Error parseando FIREBASE_SERVICE_ACCOUNT_KEY JSON:', e);
    }
  }

  // 2. Variables individuales (estándar de Vercel)
  const projectId = env.FIREBASE_PROJECT_ID || env.GCP_PROJECT || env.GOOGLE_CLOUD_PROJECT || '';
  const clientEmail = env.FIREBASE_CLIENT_EMAIL || '';
  let privateKey = env.FIREBASE_PRIVATE_KEY || '';

  if (projectId && clientEmail && privateKey) {
    // Manejar saltos de línea escapados en Vercel
    if (privateKey.includes('\\n')) {
      privateKey = privateKey.replace(/\\n/g, '\n');
    }
    // Asegurar comillas limpias
    privateKey = privateKey.replace(/^"|"$/g, '').trim();

    return {
      projectId: String(projectId).trim(),
      clientEmail: String(clientEmail).trim(),
      privateKey,
    };
  }

  return null;
}

/**
 * Obtiene configuración de Firebase Cliente (navegador o Vite)
 */
export function getFirebaseClientConfig(): FirebaseClientConfig | null {
  // 1. Configuración auto-provisionada en AI Studio (firebase-applet-config.json)
  if (firebaseAppletConfig && (firebaseAppletConfig as any).apiKey && (firebaseAppletConfig as any).projectId) {
    const cfg = firebaseAppletConfig as any;
    return {
      apiKey: cfg.apiKey,
      projectId: cfg.projectId,
      authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
      storageBucket: cfg.storageBucket || `${cfg.projectId}.firebasestorage.app`,
      messagingSenderId: cfg.messagingSenderId || '',
      appId: cfg.appId || '',
      firestoreDatabaseId: cfg.firestoreDatabaseId || undefined,
    };
  }

  // 2. Variables de entorno (Vite / Vercel)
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
    '';
  const projectId =
    viteEnv.VITE_FIREBASE_PROJECT_ID ||
    env.VITE_FIREBASE_PROJECT_ID ||
    env.FIREBASE_PROJECT_ID ||
    '';

  if (!apiKey || !projectId) return null;

  return {
    apiKey: String(apiKey).trim(),
    projectId: String(projectId).trim(),
    authDomain: viteEnv.VITE_FIREBASE_AUTH_DOMAIN || env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
    storageBucket: viteEnv.VITE_FIREBASE_STORAGE_BUCKET || env.FIREBASE_STORAGE_BUCKET || `${projectId}.appspot.com`,
    messagingSenderId: viteEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId: viteEnv.VITE_FIREBASE_APP_ID || env.FIREBASE_APP_ID || '',
    firestoreDatabaseId: viteEnv.VITE_FIREBASE_DATABASE_ID || env.FIREBASE_DATABASE_ID || undefined,
  };
}

export function isFirebaseConfigured(): boolean {
  return Boolean(getFirebaseAdminCredentials() || getFirebaseClientConfig());
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(getFirebaseAdminCredentials());
}

let cachedAdminFirestore: any = null;
let cachedClientFirestore: any = null;

/**
 * Inicializa y devuelve la instancia de Firestore usando Firebase Admin SDK (Backend / Vercel)
 */
export async function getAdminFirestore(): Promise<any | null> {
  if (cachedAdminFirestore) return cachedAdminFirestore;

  const creds = getFirebaseAdminCredentials();
  if (!creds) return null;

  try {
    const { getApps, initializeApp, cert } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');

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

    cachedAdminFirestore = getFirestore(app);
    return cachedAdminFirestore;
  } catch (err: any) {
    console.error('[Firebase Admin] Error inicializando Firestore:', err?.message || err);
    return null;
  }
}

/**
 * Inicializa y devuelve la instancia de Firestore usando Firebase Client SDK (Frontend)
 */
export async function getClientFirestore(): Promise<any | null> {
  if (cachedClientFirestore) return cachedClientFirestore;

  const config = getFirebaseClientConfig();
  if (!config) return null;

  try {
    const { initializeApp, getApps } = await import('firebase/app');
    const { getFirestore } = await import('firebase/firestore');

    const apps = getApps();
    const app = apps.length === 0 ? initializeApp(config as any) : apps[0];
    cachedClientFirestore = config.firestoreDatabaseId ? getFirestore(app, config.firestoreDatabaseId) : getFirestore(app);
    return cachedClientFirestore;
  } catch (err: any) {
    console.warn('[Firebase Client] Error inicializando Firestore cliente:', err?.message || err);
    return null;
  }
}

/**
 * Guarda o actualiza el perfil en la colección 'user_sync_profiles' de Firestore
 * Guarda: weights, feedbackLogs, bankroll, riskSettings, semaphoreThresholds, matchFeedbacks, pushSettings.
 */
export async function saveProfileToFirebase(profile: UserSyncProfile): Promise<boolean> {
  const syncKey = normalizeSyncKey(profile.syncKey);
  if (!syncKey) return false;

  const docId = syncKeyToDocId(syncKey);
  const now = new Date().toISOString();

  // 1. Intentar con Firebase Admin (Backend)
  const adminDb = await getAdminFirestore();
  if (adminDb) {
    try {
      const docRef = adminDb.collection('user_sync_profiles').doc(docId);
      const existingSnap = await docRef.get();
      const existing = existingSnap.exists ? existingSnap.data() : null;

      let finalLogs = profile.feedbackLogs || [];
      let finalFeedbacks = profile.matchFeedbacks || {};
      let finalWeights = profile.weights || DEFAULT_MODEL_WEIGHTS;

      if (existing) {
        // Combinar logs de aprendizaje sin perder datos previos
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

      const payload = {
        syncKey,
        docId,
        weights: finalWeights,
        feedbackLogs: finalLogs,
        matchFeedbacks: finalFeedbacks,
        pushSettings: profile.pushSettings || existing?.pushSettings || {},
        bankroll: typeof profile.bankroll === 'number' ? profile.bankroll : (existing?.bankroll ?? 1000),
        riskSettings: profile.riskSettings || existing?.riskSettings || {},
        semaphoreThresholds: profile.semaphoreThresholds || existing?.semaphoreThresholds || {},
        lastSyncedAt: now,
        updatedAt: now,
        createdAt: existing?.createdAt || now,
      };

      await docRef.set(payload, { merge: true });
      return true;
    } catch (err: any) {
      console.error('[Firebase Admin] Error guardando documento:', err?.message || err);
      // Fall through to try client SDK if in browser
    }
  }

  // 2. Intentar con Firebase Client SDK (Frontend)
  const clientDb = await getClientFirestore();
  if (clientDb) {
    try {
      const { doc, setDoc, getDoc } = await import('firebase/firestore');
      const docRef = doc(clientDb, 'user_sync_profiles', docId);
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
      console.error('[Firebase Client] Error guardando documento:', err?.message || err);
      return false;
    }
  }

  return false;
}

/**
 * Carga el perfil desde Firestore por syncKey (correo electrónico)
 * Busca por docId exacto y por campo 'syncKey' para máxima compatibilidad
 */
export async function loadProfileFromFirebase(syncKey: string): Promise<UserSyncProfile | null> {
  const key = normalizeSyncKey(syncKey);
  if (!key) return null;

  const docId = syncKeyToDocId(key);

  // 1. Intentar con Firebase Admin (Backend / Vercel)
  const adminDb = await getAdminFirestore();
  if (adminDb) {
    try {
      // 1.1 Búsqueda directa por docId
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

      // 1.2 Búsqueda por campo syncKey (por si se guardó con otro ID)
      const querySnap = await adminDb
        .collection('user_sync_profiles')
        .where('syncKey', '==', key)
        .limit(1)
        .get();

      if (!querySnap.empty) {
        const data = querySnap.docs[0].data();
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
      console.warn('[Firebase Admin] Error consultando perfil:', err?.message || err);
    }
  }

  // 2. Intentar con Firebase Client SDK (Frontend)
  const clientDb = await getClientFirestore();
  if (clientDb) {
    try {
      const { doc, getDoc, collection, query, where, getDocs, limit } = await import('firebase/firestore');
      const docRef = doc(clientDb, 'user_sync_profiles', docId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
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

      // Query por syncKey
      const q = query(collection(clientDb, 'user_sync_profiles'), where('syncKey', '==', key), limit(1));
      const qSnap = await getDocs(q);
      if (!qSnap.empty) {
        const data = qSnap.docs[0].data();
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
      console.warn('[Firebase Client] Error consultando perfil:', err?.message || err);
    }
  }

  return null;
}
