import { runCronCheckOddsAndNotify } from '../src/services/webPushServerService.js';

async function main() {
  const force = process.argv.includes('--force');
  console.log(`[Scheduled Check] Iniciando evaluación automática (force=${force})...`);

  try {
    const result = await runCronCheckOddsAndNotify({
      forceResendAlreadyNotified: force,
      checkScheduleWindow: !force,
    });

    console.log('[Scheduled Check] Resultado:', JSON.stringify(result, null, 2));
    process.exit(0);
  } catch (err) {
    console.error('[Scheduled Check] Error fatal:', err);
    process.exit(1);
  }
}

main();
