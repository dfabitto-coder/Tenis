import { playSuccessChime } from './audioChime';

export interface AppNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  tag?: string;
  url?: string;
  sound?: boolean;
}

// Global listener for in-app banner toast fallback
type NotificationBannerCallback = (payload: AppNotificationPayload) => void;
const bannerSubscribers = new Set<NotificationBannerCallback>();

export function subscribeToNotificationBanners(callback: NotificationBannerCallback): () => void {
  bannerSubscribers.add(callback);
  return () => {
    bannerSubscribers.delete(callback);
  };
}

export function broadcastInAppBanner(payload: AppNotificationPayload) {
  bannerSubscribers.forEach((cb) => {
    try {
      cb(payload);
    } catch (e) {
      console.warn('Error in notification callback', e);
    }
  });
}

/**
 * Register Service Worker for Mobile push notification capability
 */
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch (err) {
    console.warn('Service worker registration failed:', err);
    return null;
  }
}

/**
 * Check if the browser supports notifications
 */
export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/**
 * Request notification permissions from user
 */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!isNotificationSupported()) {
    return 'denied';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch (err) {
    console.warn('Error requesting notification permission:', err);
    return Notification.permission;
  }
}

/**
 * Send real mobile & desktop notification.
 * Works on Mobile Android (via ServiceWorker showNotification),
 * iOS 16.4+ (PWA), and Desktop.
 */
export async function triggerNotification(
  payload: AppNotificationPayload,
  options?: { soundEnabled?: boolean }
): Promise<{ success: boolean; method: 'service-worker' | 'native' | 'in-app'; permission: NotificationPermission | 'unsupported' }> {
  const soundEnabled = options?.soundEnabled !== false;

  // 1. Play sound chime
  if (soundEnabled) {
    try {
      playSuccessChime();
    } catch (e) {}
  }

  // 2. Trigger mobile phone vibration
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([200, 100, 200]);
    } catch (e) {}
  }

  // 3. Always dispatch in-app banner preview
  broadcastInAppBanner(payload);

  if (!isNotificationSupported()) {
    return { success: false, method: 'in-app', permission: 'unsupported' };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await requestNotificationPermission();
  }

  if (permission !== 'granted') {
    return { success: false, method: 'in-app', permission };
  }

  const notificationOptions: any = {
    body: payload.body,
    icon: payload.icon || '/pwa-icon.svg',
    badge: payload.badge || '/pwa-icon.svg',
    tag: payload.tag || 'acepredict-alert',
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      url: payload.url || '/',
      dateOfArrival: Date.now(),
    },
  };

  // Method A: Mobile-friendly Service Worker showNotification
  // Android Chrome & iOS PWA strictly require this method.
  if ('serviceWorker' in navigator) {
    try {
      let reg: ServiceWorkerRegistration | null | undefined = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = (await registerServiceWorker()) ?? undefined;
      }
      if (reg) {
        await reg.showNotification(payload.title, notificationOptions);
        return { success: true, method: 'service-worker', permission: 'granted' };
      }
    } catch (swErr) {
      console.warn('Service worker showNotification failed, attempting native fallback:', swErr);
    }
  }

  // Method B: Desktop / standard new Notification
  try {
    new Notification(payload.title, notificationOptions);
    return { success: true, method: 'native', permission: 'granted' };
  } catch (nativeErr) {
    console.warn('new Notification failed:', nativeErr);
    return { success: false, method: 'in-app', permission: 'granted' };
  }
}

export const DEFAULT_VAPID_PUBLIC_KEY =
  'BOTJJVZA41ZUpyA_TIfN5x3D5RNadMtSfa3qhtoFjoXTAnqvs9kAiMFaEVy98NgldMe0JqNOJHa8t7Gb_hD8Hpo';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Safely retrieves or registers the service worker without hanging on navigator.serviceWorker.ready
 */
export async function getSafeServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    return reg || null;
  } catch (err) {
    console.warn('[Push] Service worker registration error:', err);
    return null;
  }
}

/**
 * Checks if the device currently has an active Web Push subscription
 */
export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  try {
    const reg = await getSafeServiceWorkerRegistration();
    if (!reg || !reg.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Subscribes the mobile browser/PWA to background Web Push notifications (VAPID)
 * and registers the user's active Risk Profile in Firebase Firestore / server.
 */
export async function subscribeDeviceToWebPush(params?: {
  syncKey?: string;
  riskSettings?: any;
  semaphoreThresholds?: any;
  bankroll?: number;
  oddsApiKey?: string;
  weights?: any;
  sendWelcome?: boolean;
}): Promise<{
  success: boolean;
  subscription?: PushSubscriptionJSON;
  message: string;
}> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      success: false,
      message: 'Tu navegador no soporta Service Workers. En iPhone usa Safari y pulsa "Compartir -> Agregar a Inicio".',
    };
  }

  if (!('PushManager' in window)) {
    return {
      success: false,
      message: 'PushManager no disponible. En iPhone (iOS 16.4+) debes instalar la app en la Pantalla de Inicio primero.',
    };
  }

  const permission = await requestNotificationPermission();
  if (permission !== 'granted') {
    return {
      success: false,
      message: 'Permiso denegado. Activa las notificaciones en los ajustes de tu navegador o celular.',
    };
  }

  try {
    const reg = await getSafeServiceWorkerRegistration();
    if (!reg || !reg.pushManager) {
      return { success: false, message: 'No se pudo inicializar el PushManager en este navegador.' };
    }

    // Fetch public VAPID key from server (with fast timeout fallback)
    let publicKey = DEFAULT_VAPID_PUBLIC_KEY;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const keyRes = await fetch('/api/push/subscribe', { signal: controller.signal });
      clearTimeout(timeoutId);
      if (keyRes.ok) {
        const keyData = await keyRes.json();
        if (keyData?.publicKey) publicKey = keyData.publicKey;
      }
    } catch {}

    const applicationServerKey = urlBase64ToUint8Array(publicKey);
    let sub: PushSubscription | null = null;
    try {
      sub = await reg.pushManager.getSubscription();
    } catch {}

    // Verify key validity
    if (sub) {
      const keys = sub.toJSON().keys;
      if (!keys || !keys.p256dh || !keys.auth) {
        try {
          await sub.unsubscribe();
        } catch {}
        sub = null;
      }
    }

    if (!sub) {
      try {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as unknown as BufferSource,
        });
      } catch {
        // If subscribe failed due to existing key mismatch, unsubscribe and retry once
        try {
          const oldSub = await reg.pushManager.getSubscription();
          if (oldSub) await oldSub.unsubscribe();
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationServerKey as unknown as BufferSource,
          });
        } catch (retryErr: any) {
          throw new Error(retryErr?.message || 'Error al autorizar Push en el dispositivo.');
        }
      }
    }

    const subJson = sub.toJSON();
    try {
      localStorage.setItem('acepredict_webpush_subscribed', 'true');
    } catch {}

    // Sync to backend with a 3.5s timeout (non-blocking if server network is slow)
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          action: 'subscribe',
          subscription: subJson,
          syncKey: params?.syncKey || localStorage.getItem('acepredict_cloud_sync_key') || '',
          riskSettings:
            params?.riskSettings ||
            JSON.parse(localStorage.getItem('acepredict_risk_profile_settings_v1') || 'null') ||
            undefined,
          semaphoreThresholds:
            params?.semaphoreThresholds ||
            JSON.parse(localStorage.getItem('acepredict_semaphore_thresholds_v1') || 'null') ||
            undefined,
          bankroll: params?.bankroll || Number(localStorage.getItem('tenis_bankroll_units') || 1000),
          oddsApiKey: params?.oddsApiKey || localStorage.getItem('tenis_odds_api_key') || '',
          weights: params?.weights || undefined,
          sendWelcome: params?.sendWelcome !== false,
        }),
      });
      clearTimeout(timeoutId);
    } catch (e) {
      console.warn('[Push] Background server sync warning:', e);
    }

    return {
      success: true,
      subscription: subJson,
      message: '¡Suscripción Push activada en este celular!',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error al registrar la suscripción Web Push.',
    };
  }
}

/**
 * Silently syncs updated Risk Profile thresholds to the existing Web Push subscription
 * so the 3x/day Vercel Cron Job always evaluates the user's latest settings.
 */
export async function syncWebPushProfileToServer(params?: {
  riskSettings?: any;
  semaphoreThresholds?: any;
  syncKey?: string;
  oddsApiKey?: string;
}): Promise<void> {
  try {
    const sub = await getExistingPushSubscription();
    if (!sub) return;
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sync-profile',
        subscription: sub.toJSON(),
        syncKey: params?.syncKey || localStorage.getItem('acepredict_cloud_sync_key') || '',
        riskSettings:
          params?.riskSettings ||
          JSON.parse(localStorage.getItem('acepredict_risk_profile_settings_v1') || 'null') ||
          undefined,
        semaphoreThresholds:
          params?.semaphoreThresholds ||
          JSON.parse(localStorage.getItem('acepredict_semaphore_thresholds_v1') || 'null') ||
          undefined,
        oddsApiKey: params?.oddsApiKey || localStorage.getItem('tenis_odds_api_key') || '',
        sendWelcome: false,
      }),
    });
  } catch {}
}

/**
 * Triggers a server-dispatched Web Push notification after `delayMs` (default 5000ms = 5s)
 * so the user can lock their phone or close the app/browser and verify it rings in the background.
 */
export async function sendDelayedBackgroundPushTest(delayMs: number = 5000): Promise<{
  success: boolean;
  message: string;
}> {
  try {
    const reg = await getSafeServiceWorkerRegistration();
    let sub = await getExistingPushSubscription();
    if (!sub) {
      const subRes = await subscribeDeviceToWebPush({ sendWelcome: false });
      if (!subRes.success) {
        return { success: false, message: subRes.message };
      }
      sub = await getExistingPushSubscription();
    }

    let mode = 'value_puro';
    try {
      const parsed = JSON.parse(localStorage.getItem('acepredict_risk_profile_settings_v1') || '{}');
      if (parsed?.activeMode) mode = parsed.activeMode;
    } catch {}

    const modeLabel = mode === 'favoritos_seguros' ? '🛡️ Favoritos Seguros' : '⚡ Value Puro';
    const testTitle = `🟢 APOSTAR (Prueba App Cerrada) • ${modeLabel}`;
    const testBody =
      mode === 'favoritos_seguros'
        ? `Jannik Sinner @1.48 vs Taylor Fritz • Prob Modelo: 74.5% • Ventaja: +6.9% en Pinnacle • Stake 1/4 Kelly: +2.4 u.`
        : `Carlos Alcaraz @1.85 vs Daniil Medvedev • Prob Modelo: 61.2% • Ventaja: +7.1% en Pinnacle • Stake 1/4 Kelly: +2.1 u.`;

    // 1. Service Worker background execution budget via event.waitUntil
    if (reg) {
      const targetWorker = reg.active || reg.waiting || reg.installing;
      if (targetWorker) {
        targetWorker.postMessage({
          type: 'SCHEDULE_DELAYED_NOTIFICATION',
          delayMs,
          title: testTitle,
          body: testBody,
        });
      }
    }

    // 2. Server delivery: dispatch via HTTP with keepalive: true so browser networking doesn't drop it on screen lock
    if (sub) {
      fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          action: 'test-background',
          delayMs,
          subscription: sub.toJSON(),
          syncKey: localStorage.getItem('acepredict_cloud_sync_key') || '',
          riskSettings: JSON.parse(localStorage.getItem('acepredict_risk_profile_settings_v1') || 'null') || undefined,
          semaphoreThresholds: JSON.parse(localStorage.getItem('acepredict_semaphore_thresholds_v1') || 'null') || undefined,
          oddsApiKey: localStorage.getItem('tenis_odds_api_key') || '',
        }),
      }).catch(() => {});
    }

    return {
      success: true,
      message: '¡Prueba programada! Sal de la app o bloquea tu teléfono ahora; la recibirás en 5 segundos.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error al programar la prueba de notificación.',
    };
  }
}

/**
 * Manually triggers /api/cron/check-odds to test the exact Vercel Cron Job logic
 */
export async function triggerManualCronOddsCheck(): Promise<{
  success: boolean;
  matchesScanned?: number;
  apostarCount?: number;
  apostarPicks?: any[];
  notificationsSent?: number;
  requestsRemaining?: number | null;
  fromOddsCache?: boolean;
  message: string;
}> {
  try {
    const sub = await getExistingPushSubscription();
    const res = await fetch('/api/cron/check-odds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        force: true,
        endpoint: sub ? sub.endpoint : undefined,
        riskSettings: JSON.parse(localStorage.getItem('acepredict_risk_profile_settings_v1') || 'null') || undefined,
        semaphoreThresholds: JSON.parse(localStorage.getItem('acepredict_semaphore_thresholds_v1') || 'null') || undefined,
        apiKey: localStorage.getItem('tenis_odds_api_key') || undefined,
      }),
    });
    const data = await res.json();
    return {
      success: Boolean(res.ok && data.success),
      matchesScanned: data.matchesScanned,
      apostarCount: data.apostarCount,
      apostarPicks: data.apostarPicks,
      notificationsSent: data.notificationsSent,
      requestsRemaining: data.requestsRemaining,
      fromOddsCache: data.fromOddsCache,
      message: data.message || 'Revisión de cuotas completada.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error ejecutando /api/cron/check-odds.',
    };
  }
}

