/**
 * Vercel Serverless Function: /api/tennis/scan-injury-news
 * Disabled honestly until a verified real-time official ATP/WTA medical feed exists.
 * Returns structured JSON consistently across Vercel and Express.
 */
export default async function handler(_req: any, res: any) {
  return res.status(200).json({
    success: true,
    disabled: true,
    alerts: [],
    scannedAt: new Date().toISOString(),
    message:
      'Escáner automático de lesiones desactivado: sin fuente oficial gratuita en tiempo real (se retiró la lista manual obsoleta).',
  });
}
