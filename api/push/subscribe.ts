/**
 * /api/push/subscribe
 * Neutralized endpoint: Fast, immediate response (<5ms)
 * All real alerts are reliably delivered via Telegram Bot.
 * Prevents Vercel 300-second serverless execution timeouts.
 */
export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control, Pragma');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Instant response to eliminate any hanging promises or timeouts
  return res.status(200).json({
    success: true,
    channel: 'telegram',
    message: 'Canal activo: Bot de Telegram (@Pre_diction_bot). Web Push en segundo plano deprecado con éxito.',
  });
}
