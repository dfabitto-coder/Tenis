import { runCronCheckOddsAndNotify } from '../src/services/webPushServerService.js';

async function main() {
  const force = process.argv.includes('--force');
  console.log(`[Scheduled Check] Iniciando evaluación automática 24/7 (force=${force})...`);

  const vercelUrl = process.env.VERCEL_APP_URL || process.env.APP_URL;
  let intentoVercel = false;

  if (vercelUrl && !vercelUrl.includes('tu-app')) {
    intentoVercel = true; // Marcamos que intentaremos en Vercel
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
      } else {
        console.warn(`[Scheduled Check] Vercel respondió con error ${res.status}.`);
      }
    } catch (e) {
      console.warn('[Scheduled Check] Aviso: Vercel demoró o falló la conexión.', e);
    }
  }

  // SI YA INTENTAMOS EN VERCEL, NOS SALIMOS PARA NO DUPLICAR EL MENSAJE
  if (intentoVercel) {
    console.log('[Scheduled Check] Proceso delegado a Vercel. Saliendo para evitar duplicados.');
    process.exit(0);
  }

  // Solo ejecuta localmente si NO hay URL de Vercel configurada
  console.log('[Scheduled Check] No hay URL de Vercel, ejecutando localmente...');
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