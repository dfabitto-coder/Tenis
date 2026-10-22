// AcePredict Pro - Service Worker for PWA and Background Web Push Notifications
const CACHE_NAME = 'acepredict-v3';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// 1. Handle real background Web Push events (works even when browser/PWA is closed)
self.addEventListener('push', (event) => {
  let payload = {
    title: '🟢 APOSTAR Detectado • AcePredict Pro',
    body: 'Nuevo partido cumple con todos los filtros de tu Perfil de Riesgo activo.',
    icon: '/pwa-icon.svg',
    badge: '/pwa-icon.svg',
    tag: 'acepredict-apostar-' + Date.now(),
    url: '/',
    matchId: null,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch (err) {
      try {
        payload.body = event.data.text() || payload.body;
      } catch (e) {}
    }
  }

  const options = {
    body: payload.body,
    icon: payload.icon || '/pwa-icon.svg',
    badge: payload.badge || '/pwa-icon.svg',
    tag: payload.tag || 'acepredict-push',
    renotify: true,
    requireInteraction: true,
    vibrate: [200, 100, 200, 100, 350],
    data: {
      url: payload.url || '/',
      matchId: payload.matchId || null,
      timestamp: Date.now(),
    },
    actions: [
      {
        action: 'open_match',
        title: 'Ver Pick 🟢 APOSTAR',
      },
      {
        action: 'dismiss',
        title: 'Cerrar',
      },
    ],
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, options)
  );
});

// 2. Handle push notification clicks (opens or focuses the PWA)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') {
    return;
  }

  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'NOTIFICATION_CLICKED',
            matchId: event.notification.data?.matchId || null,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

// 3. Allow open webpage to trigger showNotification via Service Worker
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    event.waitUntil(
      self.registration.showNotification(title, options)
    );
  }
});

// 4. Always pass /api/ network requests through directly to the live server
self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('/api/')) {
    event.respondWith(fetch(event.request));
  }
});

