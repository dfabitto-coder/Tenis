import { fetchUpcomingAndFinishedFromEspnDirect } from '../../src/services/espnLiveService.js';
import { DEFAULT_MODEL_WEIGHTS } from '../../src/utils/supervisedEngine.js';

export default async function handler(req: any, res: any) {
  try {
    let weights = DEFAULT_MODEL_WEIGHTS;
    if (req.query?.weights) {
      try {
        weights = JSON.parse(req.query.weights as string);
      } catch (e) {}
    }

    const { matches, finishedResults } = await fetchUpcomingAndFinishedFromEspnDirect(weights);

    res.status(200).json({
      success: true,
      count: matches.length,
      isRealData: true,
      onlyUpcoming: true,
      source: 'ESPN Live API (Vercel Serverless)',
      matches,
      finishedResults: finishedResults || [],
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch matches', message: err?.message, matches: [], finishedResults: [] });
  }
}
