import {
  getVapidKeys,
  savePushSubscription,
  getAllPushSubscriptions,
  sendWebPushNotification,
  runCronCheckOddsAndNotify,
} from '../../src/services/webPushServerService.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    if (req.method === 'GET') {
      const { publicKey } = getVapidKeys();
      const subs = await getAllPushSubscriptions();
      return res.status(200).json({
        success: true,
        publicKey,
        subscribersCount: subs.length,
      });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const action = body.action || 'subscribe';

      if (action === 'subscribe' || action === 'sync-profile') {
        const sub = body.subscription;
        if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
          return res.status(400).json({
            success: false,
            error: 'Suscripción Web Push incompleta o inválida.',
          });
        }

        const stored = await savePushSubscription({
          subscription: sub,
          syncKey: body.syncKey,
          riskSettings: body.riskSettings,
          semaphoreThresholds: body.semaphoreThresholds,
          bankroll: body.bankroll,
          oddsApiKey: body.oddsApiKey,
          weights: body.weights,
          userAgent: req.headers?.['user-agent'] || '',
        });

        if (body.sendWelcome) {
          const modeLabel =
            stored.riskSettings?.activeMode === 'favoritos_seguros'
              ? '🛡️ Favoritos Seguros'
              : '⚡ Value Puro';
          sendWebPushNotification(
            { endpoint: stored.endpoint, keys: stored.keys },
            {
              title: '✅ Alertas Push Activadas • AcePredict Pro',
              body: `Tu celular recibirá alertas automáticas cuando aparezca un partido en 🟢 APOSTAR bajo tu perfil ${modeLabel}.`,
              icon: '/pwa-192x192.png',
              badge: '/favicon.ico',
              tag: 'acepredict-welcome',
            },
            stored.id
          ).catch((e) => console.warn('[WebPush] Error enviando bienvenida:', e));
        }

        return res.status(200).json({
          success: true,
          subscriptionId: stored.id,
          activeMode: stored.riskSettings?.activeMode || 'value_puro',
          message: 'Suscripción Web Push guardada y sincronizada.',
        });
      }

      if (action === 'test-background') {
        const sub = body.subscription;
        if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
          return res.status(400).json({
            success: false,
            error: 'Primero activa la suscripción Push en este dispositivo.',
          });
        }

        const stored = await savePushSubscription({
          subscription: sub,
          syncKey: body.syncKey,
          riskSettings: body.riskSettings,
          semaphoreThresholds: body.semaphoreThresholds,
          bankroll: body.bankroll,
          oddsApiKey: body.oddsApiKey,
          weights: body.weights,
          userAgent: req.headers?.['user-agent'] || '',
        });

        const mode = stored.riskSettings?.activeMode || 'value_puro';
        const modeLabel = mode === 'favoritos_seguros' ? '🛡️ Favoritos Seguros' : '⚡ Value Puro';
        const notificationPayload = {
          title: `🟢 APOSTAR (Prueba App Cerrada) • ${modeLabel}`,
          body:
            mode === 'favoritos_seguros'
              ? `Jannik Sinner @1.48 vs Taylor Fritz • Prob Modelo: 74.5% • Ventaja: +6.9% en Pinnacle • Stake 1/4 Kelly: +2.4 u.`
              : `Carlos Alcaraz @1.85 vs Daniil Medvedev • Prob Modelo: 61.2% • Ventaja: +7.1% en Pinnacle • Stake 1/4 Kelly: +2.1 u.`,
          icon: '/pwa-192x192.png',
          badge: '/favicon.ico',
          tag: `acepredict-bg-test-${Date.now()}`,
          url: '/',
        };

        // Send real Web Push directly to the device subscription via FCM / APNs
        const pushRes = await sendWebPushNotification(
          { endpoint: stored.endpoint, keys: stored.keys },
          notificationPayload,
          stored.id
        );

        return res.status(200).json({
          success: pushRes.sent,
          sentRealPick: false,
          error: pushRes.error,
          message: pushRes.sent
            ? 'Notificación Web Push enviada con éxito desde el servidor.'
            : `Error al enviar Web Push: ${pushRes.error}`,
        });
      }

      return res.status(400).json({ success: false, error: 'Acción no reconocida' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[/api/push/subscribe] Error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Error procesando suscripción Web Push',
    });
  }
}
