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

    const sportsRes = await fetch(
      `https://api.the-odds-api.com/v4/sports/?apiKey=${encodeURIComponent(cacheKey)}`
    ).catch(() => null);

    const events: any[] = [];
    let remaining: string | null = null;
    let used: string | null = null;

    if (sportsRes && sportsRes.ok) {
      const sportsData = await sportsRes.json();
      const activeTennisKeys = Array.isArray(sportsData)
        ? sportsData
            .filter((sport: any) => sport.group === 'Tennis' && sport.active)
            .map((sport: any) => sport.key)
        : [];

      if (activeTennisKeys.length > 0) {
        const fetchPromises = activeTennisKeys.map((key: string) =>
          fetch(
            `https://api.the-odds-api.com/v4/sports/${key}/odds/?apiKey=${encodeURIComponent(
              cacheKey
            )}&regions=eu,us,uk&markets=h2h`
          ).catch(() => null)
        );

        const results = await Promise.all(fetchPromises);
        for (const rRes of results) {
          if (rRes && rRes.ok) {
            remaining = rRes.headers.get('x-requests-remaining') || remaining;
            used = rRes.headers.get('x-requests-used') || used;
            const data = await rRes.json();
            if (Array.isArray(data)) {
              events.push(...data);
            }
          }
        }
      }
    }

    if (events.length > 0) {
      serverlessOddsCache[cacheKey] = {
        timestamp: now,
        data: events,
        remaining,
        used,
      };
    }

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
