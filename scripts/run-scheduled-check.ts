import { runCronCheckOddsAndNotify } from '../src/services/webPushServerService.js';

async function main() {
  const force = process.argv.includes('--force');
  console.log(`[Scheduled Check] Iniciando evaluación automática 24/7 (force=${force})...`);

  const vercelUrl = process.env.VERCEL_APP_URL || process.env.APP_URL;
  if (vercelUrl && !vercelUrl.includes('tu-app')) {
    try {
      const cleanUrl = vercelUrl.replace(/\/+$/, '');
      const endpoint = `${cleanUrl}/api/cron/check-odds?automated=1${force ? '&force=1' : ''}`;
      console.log(`[Scheduled Check] Notificando endpoint en la nube: ${endpoint}`);
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        console.log('[Scheduled Check] Respuesta de Vercel/Cloud:', JSON.stringify(json, null, 2));
        process.exit(0);
      }
    } catch (e) {
      console.warn('[Scheduled Check] Aviso al conectar con endpoint remoto, evaluando localmente:', e);
    }
  }

  try {
    const result = await runCronCheckOddsAndNotify({
      forceResendAlreadyNotified: force,
      checkScheduleWindow: !force,
    });

    console.log('[Scheduled Check] Resultado de evaluación:', JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (err) {
    console.error('[Scheduled Check] Error fatal:', err);
    process.exit(1);
  }
}

main();
