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
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/favicon.ico',
    tag: payload.tag || 'acepredict-alert',
    renotify: true,
    data: {
      url: payload.url || '/',
      dateOfArrival: Date.now(),
    },
  };

  // Method A: Mobile-friendly Service Worker showNotification
  // Android Chrome strictly requires this method.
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
