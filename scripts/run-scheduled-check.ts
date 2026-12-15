import { runCronCheckOddsAndNotify } from '../src/services/webPushServerService.js';

async function main() {
  const force = process.argv.includes('--force');
  console.log(`[Scheduled Check] Iniciando evaluación automática 24/7 (force=${force})...`);

  const vercelUrl = process.env.VERCEL_APP_URL || process.env.APP_URL;
  let vercelSucceeded = false;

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
        vercelSucceeded = true;
      } else {
        console.warn(`[Scheduled Check] Vercel respondió con error ${res.status}. Ejecutando respaldo local...`);
      }
    } catch (e) {
      console.warn('[Scheduled Check] Aviso: Vercel demoró o falló la conexión. Ejecutando respaldo local...', e);
    }
  }

  // Si Vercel respondió OK, salimos para no duplicar el mensaje
  if (vercelSucceeded) {
    console.log('[Scheduled Check] Proceso completado en Vercel. Saliendo para evitar duplicados.');
    process.exit(0);
  }

  // Ejecuta localmente si no hay URL de Vercel configurada o si Vercel falló
  console.log('[Scheduled Check] Ejecutando evaluación localmente...');
  try {
    const result = await runCronCheckOddsAndNotify({
      forceResendAlreadyNotified: force,
      checkScheduleWindow: !force,
      isAutomated: true,
    });

    console.log('[Scheduled Check] Resultado de evaluación local:', JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (err) {
    console.error('[Scheduled Check] Error fatal:', err);
    process.exit(1);
  }
}

main();