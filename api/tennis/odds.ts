/**
 * Vercel Serverless Function: /api/tennis/odds
 * Fetches live ATP & WTA odds from The Odds API with shared Redis cache and quota protection
 */
import { fetchOddsEventsWithQuotaProtection } from '../../src/services/webPushServerService.js';

export default async function handler(req: any, res: any) {
  try {
    const apiKey =
      (req.query?.apiKey as string) ||
      process.env.ODDS_API_KEY ||
      process.env.VITE_ODDS_API_KEY ||
      '';

    if (!apiKey || !apiKey.trim()) {
      return res.status(200).json({
        success: true,
        events: [],
        requestsRemaining: null,
        requestsUsed: null,
        note: 'No API key configured for The Odds API.',
      });
    }

    const forceRefresh = req.query?.force === '1' || req.query?.force === 'true';
    const { events, remaining, used, fromCache, errorStatus, blockedReason } =
      await fetchOddsEventsWithQuotaProtection(apiKey.trim(), {
        forceRefresh,
        isAutomated: false,
      });

    return res.status(200).json({
      success: true,
      events,
      count: events.length,
      fromCache,
      requestsRemaining: remaining !== null ? String(remaining) : null,
      requestsUsed: used !== null ? String(used) : null,
      errorStatus: errorStatus ?? null,
      blockedReason: blockedReason ?? null,
      source: fromCache ? 'The Odds API (Caché Redis Protegido)' : 'The Odds API',
    });
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      events: [],
      error: err?.message || 'Error querying odds API',
    });
  }
}
