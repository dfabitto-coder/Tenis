/**
 * Vercel Serverless Function: /api/tennis/odds
 * Fetches live ATP & WTA odds from The Odds API (Pinnacle & Bet365)
 */

// In-memory cache for serverless instance
let serverlessOddsCache: { [key: string]: { timestamp: number; data: any; remaining: string | null; used: string | null } } = {};
const ODDS_CACHE_TTL_MS = 25 * 60 * 1000;

export default async function handler(req: any, res: any) {
  try {
    const apiKey =
      (req.query?.apiKey as string) ||
      process.env.ODDS_API_KEY ||
      process.env.VITE_ODDS_API_KEY ||
      '';

    if (!apiKey) {
      return res.status(200).json({
        success: true,
        events: [],
        requestsRemaining: null,
        requestsUsed: null,
        note: 'No API key configured for The Odds API. Using calibrated real-market multi-bookmaker consensus.',
      });
    }

    const cacheKey = apiKey.trim();
    const now = Date.now();
    const cached = serverlessOddsCache[cacheKey];

    if (cached && now - cached.timestamp < ODDS_CACHE_TTL_MS) {
      return res.status(200).json({
        success: true,
        events: cached.data,
        count: cached.data.length,
        fromCache: true,
        cacheAgeMinutes: Math.round((now - cached.timestamp) / 60000),
        requestsRemaining: cached.remaining,
        requestsUsed: cached.used,
        source: 'The Odds API (Caché Servidor Protegido)',
      });
    }

    const [atpRes, wtaRes] = await Promise.all([
      fetch(
        `https://api.the-odds-api.com/v4/sports/tennis_atp/odds/?apiKey=${encodeURIComponent(
          apiKey
        )}&regions=eu,us,uk&markets=h2h`
      ).catch(() => null),
      fetch(
        `https://api.the-odds-api.com/v4/sports/tennis_wta/odds/?apiKey=${encodeURIComponent(
          apiKey
        )}&regions=eu,us,uk&markets=h2h`
      ).catch(() => null),
    ]);

    const events: any[] = [];
    let remaining: string | null = null;
    let used: string | null = null;

    if (atpRes && atpRes.ok) {
      remaining = atpRes.headers.get('x-requests-remaining') || remaining;
      used = atpRes.headers.get('x-requests-used') || used;
      const atpData = await atpRes.json();
      if (Array.isArray(atpData)) events.push(...atpData);
    }
    if (wtaRes && wtaRes.ok) {
      remaining = wtaRes.headers.get('x-requests-remaining') || remaining;
      used = wtaRes.headers.get('x-requests-used') || used;
      const wtaData = await wtaRes.json();
      if (Array.isArray(wtaData)) events.push(...wtaData);
    }

    serverlessOddsCache[cacheKey] = {
      timestamp: now,
      data: events,
      remaining,
      used,
    };

    return res.status(200).json({
      success: true,
      events,
      count: events.length,
      fromCache: false,
      requestsRemaining: remaining,
      requestsUsed: used,
      source: 'The Odds API',
    });
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      events: [],
      error: err?.message || 'Error querying odds API',
    });
  }
}
