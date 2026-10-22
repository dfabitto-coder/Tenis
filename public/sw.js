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
    icon: '/pwa-192x192.png',
    badge: '/favicon.ico',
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

  const primaryOptions = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/favicon.ico',
    tag: payload.tag || 'acepredict-push',
    renotify: true,
    data: {
      url: payload.url || '/',
      matchId: payload.matchId || null,
      timestamp: Date.now(),
    },
  };

  event.waitUntil(
    self.registration
      .showNotification(payload.title, primaryOptions)
      .catch((err) => {
        // Fallback for strict mobile browsers that fail with custom options
        return self.registration.showNotification(payload.title, {
          body: payload.body,
        });
      })
  );
});

// 2. Handle push notification clicks (opens or focuses the PWA)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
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

// 3. Message listener: handles foreground SHOW_NOTIFICATION and background SCHEDULE_DELAYED_NOTIFICATION
self.addEventListener('message', (event) => {
  if (!event.data) return;

  // Immediate show notification
  if (event.data.type === 'SHOW_NOTIFICATION') {
    const { title, options } = event.data;
    event.waitUntil(
      self.registration.showNotification(title, options).catch(() => {
        return self.registration.showNotification(title, { body: options?.body || '' });
      })
    );
  }

  // Guaranteed delayed notification for background/closed-app testing
  if (event.data.type === 'SCHEDULE_DELAYED_NOTIFICATION') {
    const { delayMs, title, body } = event.data;
    const waitPromise = new Promise((resolve) => {
      setTimeout(async () => {
        try {
          await self.registration.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/favicon.ico',
            tag: 'acepredict-test-' + Date.now(),
            renotify: true,
            data: { url: '/', timestamp: Date.now() },
          });
        } catch (e) {
          try {
            await self.registration.showNotification(title, { body });
          } catch (err) {}
        }
        resolve();
      }, delayMs || 5000);
    });

    event.waitUntil(waitPromise);
  }
});

// 4. Always pass /api/ network requests through directly to the live server
self.addEventListener('fetch', (event) => {
  if (event.request.url.includes('/api/')) {
    event.respondWith(fetch(event.request));
  }
});


