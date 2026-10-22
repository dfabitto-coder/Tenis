import { runCronCheckOddsAndNotify } from '../../src/services/webPushServerService.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const forceResend =
      req.query?.force === '1' ||
      req.query?.force === 'true' ||
      req.body?.force === true;

    const checkScheduleWindow =
      req.query?.automated === '1' ||
      req.query?.automated === 'true' ||
      req.body?.automated === true;

    const targetEndpoint = req.body?.endpoint || (req.query?.endpoint as string) || undefined;
    const overrideRiskSettings = req.body?.riskSettings || undefined;
    const overrideSemaphoreThresholds = req.body?.semaphoreThresholds || undefined;
    const overrideApiKey = req.body?.apiKey || (req.query?.apiKey as string) || undefined;

    const result = await runCronCheckOddsAndNotify({
      forceResendAlreadyNotified: forceResend,
      checkScheduleWindow,
      targetEndpoint,
      overrideRiskSettings,
      overrideSemaphoreThresholds,
      overrideApiKey,
    });

    return res.status(200).json({
      ...result,
      cronSchedule: 'Sincronizado con los horarios elegidos en la aplicación (Firebase Firestore)',
      quotaProtection: 'Solo consume API en las horas exactas seleccionadas por el usuario',
    });
  } catch (err: any) {
    console.error('[/api/cron/check-odds] Error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Error ejecutando revisión de cuotas y notificaciones en Telegram',
    });
  }
}
