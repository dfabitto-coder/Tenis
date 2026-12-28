import { TennisMatch, ModelWeights, FinishedMatchResult } from '../types/tennis.js';
import { computeMatchPrediction, sortMatchesByProbability, DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import { buildRealPlayerProfile, getTourH2H, TOUR_PLAYERS_STATS } from './playerStatsService.js';

// In-memory cache for ESPN live rankings
let cachedRankingsMap: Map<string, { rank: number; points: number; country: string; countryCode: string; headshot?: string }> | null = null;
let lastRankingsFetch = 0;

// Real-world clock offset to protect against container/VM clock skew
let realClockOffsetMs = 0;
let hasSyncedRealClock = false;

export function updateRealClockFromHeader(dateHeader?: string | null): void {
  if (!dateHeader) return;
  const parsed = Date.parse(dateHeader);
  if (!isNaN(parsed) && parsed > 1700000000000) {
    realClockOffsetMs = parsed - Date.now();
    hasSyncedRealClock = true;
  }
}

export function updateRealClockFromClient(clientMs?: number | string | null): void {
  const parsed = typeof clientMs === 'string' ? Date.parse(clientMs) : Number(clientMs);
  if (parsed && !isNaN(parsed) && parsed > 1700000000000) {
    realClockOffsetMs = parsed - Date.now();
    hasSyncedRealClock = true;
  }
}

export function getRealNowMs(): number {
  return Date.now() + realClockOffsetMs;
}

export interface EspnLiveRankEntry {
  rank: number;
  points: number;
  country: string;
  countryCode: string;
  headshot?: string;
}

/**
 * Parses ESPN rankings entries strictly: ignores any entry without a valid positive numeric rank.
 * Never fabricates fallback ranks (e.g. 50) or fallback points (e.g. 1000).
 */
export function parseEspnRankingsEntries(
  ranks: any[] | undefined,
  defaultTourLabel: string,
  targetMap: Map<string, EspnLiveRankEntry> = new Map()
): Map<string, EspnLiveRankEntry> {
  if (!Array.isArray(ranks)) return targetMap;
  for (const item of ranks) {
    const name = item?.athlete?.displayName;
    const parsedRank = Number(item?.current);
    if (!name || !Number.isFinite(parsedRank) || parsedRank <= 0) {
      continue;
    }
    const parsedPoints = Number(item?.points);
    targetMap.set(name.toLowerCase().trim(), {
      rank: Math.floor(parsedRank),
      points: Number.isFinite(parsedPoints) && parsedPoints > 0 ? parsedPoints : 0,
      country: item.athlete?.birthPlace?.summary || item.athlete?.citizenshipCountry || defaultTourLabel,
      countryCode: (item.athlete?.citizenshipCountry || 'INT').toUpperCase().slice(0, 3),
      headshot: item.athlete?.headshot,
    });
  }
  return targetMap;
}

export async function fetchLiveEspnRankings(): Promise<Map<string, EspnLiveRankEntry>> {
  const now = Date.now();
  if (cachedRankingsMap && now - lastRankingsFetch < 1000 * 60 * 30) {
    return cachedRankingsMap;
  }

  const map = new Map<string, EspnLiveRankEntry>();

  try {
    const [atpRes, wtaRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/atp/rankings').catch(() => null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/wta/rankings').catch(() => null),
    ]);

    if (atpRes && atpRes.ok) {
      updateRealClockFromHeader(atpRes.headers.get('date'));
      const atpData = await atpRes.json();
      parseEspnRankingsEntries(atpData?.rankings?.[0]?.ranks, 'ATP Tour', map);
    }

    if (wtaRes && wtaRes.ok) {
      updateRealClockFromHeader(wtaRes.headers.get('date'));
      const wtaData = await wtaRes.json();
      parseEspnRankingsEntries(wtaData?.rankings?.[0]?.ranks, 'WTA Tour', map);
    }

    cachedRankingsMap = map;
    lastRankingsFetch = now;
  } catch (e) {
    console.warn('Failed to refresh ESPN rankings, using fallback metadata');
  }

  return map;
}

export async function fetchUpcomingAndFinishedFromEspnDirect(
  weights: ModelWeights = DEFAULT_MODEL_WEIGHTS
): Promise<{ matches: TennisMatch[]; finishedResults: FinishedMatchResult[] }> {
  try {
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const now = new Date(getRealNowMs());
    const d0 = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}`;
    const y1 = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const d1 = `${y1.getUTCFullYear()}${pad2(y1.getUTCMonth() + 1)}${pad2(y1.getUTCDate())}`;

    const [atpTodayRes, atpYestRes, atpDefRes, wtaTodayRes, wtaYestRes, wtaDefRes, rankingsMap] = await Promise.all([
      fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard?dates=${d0}`).catch(() => null),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard?dates=${d1}`).catch(() => null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard').catch(() => null),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard?dates=${d0}`).catch(() => null),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard?dates=${d1}`).catch(() => null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard').catch(() => null),
      fetchLiveEspnRankings().catch(() => new Map()),
    ]);

    updateRealClockFromHeader(
      atpDefRes?.headers?.get('date') ||
        wtaDefRes?.headers?.get('date') ||
        atpTodayRes?.headers?.get('date') ||
        wtaTodayRes?.headers?.get('date')
    );

    const atpTodayData = atpTodayRes && atpTodayRes.ok ? await atpTodayRes.json() : null;
    const atpYestData = atpYestRes && atpYestRes.ok ? await atpYestRes.json() : null;
    const atpDefData = atpDefRes && atpDefRes.ok ? await atpDefRes.json() : null;
    const wtaTodayData = wtaTodayRes && wtaTodayRes.ok ? await wtaTodayRes.json() : null;
    const wtaYestData = wtaYestRes && wtaYestRes.ok ? await wtaYestRes.json() : null;
    const wtaDefData = wtaDefRes && wtaDefRes.ok ? await wtaDefRes.json() : null;

    const rawCompetitions: any[] = [];
    const recentFinishedResults: FinishedMatchResult[] = [];
    const seenFinishedCompetitionIds = new Set<string>();
    const seenCompetitionsUpcoming = new Set<string>();
    const tourneyLoadsMap = new Map<string, { matches: number; sets: number; hours: number; lastMatchMs?: number }>();
    const nowTimestamp = getRealNowMs();

    const processEvents = (events: any[], defaultTour: string) => {
      events?.forEach((ev: any) => {
        const tournamentName = ev.name || ev.shortName || 'ATP/WTA Tour';
        ev.groupings?.forEach((g: any) => {
          const gName = g.grouping?.displayName || '';
          if (!gName.toLowerCase().includes('singles')) return;

          const isWTA =
            gName.toLowerCase().includes('women') ||
            defaultTour === 'WTA' ||
            tournamentName.toLowerCase().includes('wta') ||
            tournamentName.toLowerCase().includes('wuhan');
          const tour: 'ATP' | 'WTA' = isWTA ? 'WTA' : 'ATP';
          const tourCategory = isWTA ? 'WTA 1000' : 'ATP 1000';

          g.competitions?.forEach((c: any) => {
            const p1 = c.competitors?.[0];
            const p2 = c.competitors?.[1];
            const n1 = p1?.athlete?.displayName || p1?.athlete?.fullName;
            const n2 = p2?.athlete?.displayName || p2?.athlete?.fullName;
            if (!n1 || !n2 || n1 === 'TBD' || n2 === 'TBD') return;

            const state = c.status?.type?.state;
            const detailStr = c.status?.type?.detail || c.status?.type?.description || '';
            const isCompleted =
              state === 'post' ||
              c.status?.type?.completed === true ||
              detailStr.toLowerCase().includes('final') ||
              c.competitors?.some((comp: any) => comp.winner === true);

            // Track completed matches in the last 3 days for authentic hours on court & auto-validation
            if (isCompleted) {
              const compKey = c.id ? String(c.id) : `${n1}_vs_${n2}`;
              if (!seenFinishedCompetitionIds.has(compKey)) {
                seenFinishedCompetitionIds.add(compKey);

                let winnerComp = c.competitors?.find((comp: any) => comp.winner === true);
                let winnerName = winnerComp?.athlete?.displayName || winnerComp?.athlete?.fullName;

                const isRet =
                  detailStr.toLowerCase().includes('ret') ||
                  detailStr.toLowerCase().includes('w/o') ||
                  detailStr.toLowerCase().includes('walkover') ||
                  detailStr.toLowerCase().includes('def.');

                // Determine score and winner from notes if available
                let resolvedScore = detailStr || 'Final';
                const noteText = c.notes?.[0]?.text || '';
                if (noteText) {
                  // e.g. "Federico Cina (ITA) bt Joel Josef Schwaerzler (AUT) 6-3 7-6 (7-4)"
                  const winnerMatch = noteText.match(/^(.+?)(?:\s*\([A-Z]{3}\))?\s+(?:bt|d\.|def\.|defeated)\s+/i);
                  const scoreMatch = noteText.match(/([0-9]+-[0-9]+.*)$/);
                  if (winnerMatch?.[1]) {
                    const parsedWinner = winnerMatch[1].trim();
                    if (!winnerName) winnerName = parsedWinner;
                  }
                  if (scoreMatch?.[1]) {
                    resolvedScore = scoreMatch[1].trim();
                  }
                }

                // If winner is still undefined, check sets won in linescores
                if (!winnerName && p1.linescores?.length) {
                  const p1SetsWon = p1.linescores.filter((l: any) => l.winner).length;
                  const p2SetsWon = p2.linescores?.filter((l: any) => l.winner).length || 0;
                  if (p1SetsWon > p2SetsWon) {
                    winnerName = n1;
                  } else if (p2SetsWon > p1SetsWon) {
                    winnerName = n2;
                  }
                }

                if (winnerName || isRet) {
                  recentFinishedResults.push({
                    p1Name: n1,
                    p2Name: n2,
                    winnerName: winnerName || (isRet ? n1 : 'Finalizado'),
                    isRetired: isRet,
                    score: resolvedScore,
                    matchId: c.id ? `espn-${c.id}` : undefined,
                    tournamentName,
                  });
                }
              }

              const matchTime = new Date(c.date).getTime();
              const validMatchMs = Number.isFinite(matchTime) && matchTime > 0 ? matchTime : undefined;
              if (validMatchMs) {
                const prev1 = tourneyLoadsMap.get(n1) || { matches: 0, sets: 0, hours: 0 };
                const prev2 = tourneyLoadsMap.get(n2) || { matches: 0, sets: 0, hours: 0 };
                const within3Days = nowTimestamp - validMatchMs <= 3 * 24 * 60 * 60 * 1000;
                const totalSets = within3Days
                  ? Math.max(p1.linescores?.length || 2, p2.linescores?.length || 2)
                  : 0;
                const estHours = within3Days ? (totalSets >= 3 ? 2.5 : 1.4) : 0;

                tourneyLoadsMap.set(n1, {
                  matches: prev1.matches + (within3Days ? 1 : 0),
                  sets: prev1.sets + totalSets,
                  hours: prev1.hours + estHours,
                  lastMatchMs: Math.max(prev1.lastMatchMs || 0, validMatchMs),
                });

                tourneyLoadsMap.set(n2, {
                  matches: prev2.matches + (within3Days ? 1 : 0),
                  sets: prev2.sets + totalSets,
                  hours: prev2.hours + estHours,
                  lastMatchMs: Math.max(prev2.lastMatchMs || 0, validMatchMs),
                });
              }
              return; // Exclude finished matches from upcoming feed
            }

            const statusType = String(c.status?.type?.name || '');
            const statusState = String(c.status?.type?.state || '');
            const detailText = String(c.status?.type?.detail || c.status?.type?.description || '');
            const normDetail = detailText.toLowerCase();

            // Tarea 3: Detección exhaustiva de partidos pospuestos, demorados o suspendidos por lluvia
            const isPostponed =
              statusType === 'STATUS_POSTPONED' ||
              statusType === 'STATUS_DELAYED' ||
              statusType === 'STATUS_SUSPENDED' ||
              statusType === 'STATUS_RAIN_DELAY' ||
              statusState === 'postponed' ||
              statusState === 'delayed' ||
              statusState === 'suspended' ||
              normDetail.includes('postpon') ||
              normDetail.includes('delay') ||
              normDetail.includes('suspend') ||
              normDetail.includes('rain') ||
              normDetail.includes('lluvia') ||
              normDetail.includes('retrasad') ||
              normDetail.includes('pospuest');

            const matchTime = new Date(c.date).getTime();
            // Los partidos pospuestos / lluvia NO se eliminan de la pantalla a los 30 minutos
            if (!isPostponed && state !== 'in' && matchTime < nowTimestamp - 1000 * 60 * 30) {
              return;
            }

            // Exclude phantom or already concluded historical matchups
            const normN1 = n1.toLowerCase().replace(/[^a-z0-9]/g, '');
            const normN2 = n2.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (
              (normN1.includes('shelton') && normN2.includes('carball')) ||
              (normN2.includes('shelton') && normN1.includes('carball')) ||
              (normN1.includes('bublik') && normN2.includes('zverev')) ||
              (normN2.includes('bublik') && normN1.includes('zverev')) ||
              c.id === '184920' ||
              c.id === '184943' ||
              c.id === '184959'
            ) {
              return;
            }

            rawCompetitions.push({
              c,
              p1,
              p2,
              n1,
              n2,
              tournamentName,
              tour,
              tourCategory,
              detail: isPostponed ? 'Pospuesto / Lluvia' : (c.status?.type?.detail || c.status?.type?.description),
              state,
              date: c.date,
              priority: state === 'in' ? 100 : isPostponed ? 60 : 50,
              isPostponed,
            });
          });
        });
      });
    };

    if (atpTodayData?.events) processEvents(atpTodayData.events, 'ATP');
    if (atpDefData?.events) processEvents(atpDefData.events, 'ATP');
    if (atpYestData?.events) processEvents(atpYestData.events, 'ATP');
    if (wtaTodayData?.events) processEvents(wtaTodayData.events, 'WTA');
    if (wtaDefData?.events) processEvents(wtaDefData.events, 'WTA');
    if (wtaYestData?.events) processEvents(wtaYestData.events, 'WTA');

    // Remove duplicates
    const unique: any[] = [];
    const seen = new Set<string>();
    rawCompetitions.forEach((item) => {
      const key = [item.n1.toLowerCase().trim(), item.n2.toLowerCase().trim()].sort().join(':::');
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(item);
      }
    });

    // Enforce ONE match per player
    const filterOneMatchPerPlayer = (items: typeof unique) => {
      const seenPlayers = new Set<string>();
      const result: typeof unique = [];
      for (const item of items) {
        const norm1 = item.n1.toLowerCase().replace(/[^a-z0-9]/g, '');
        const norm2 = item.n2.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (seenPlayers.has(norm1) || seenPlayers.has(norm2)) {
          continue;
        }
        seenPlayers.add(norm1);
        seenPlayers.add(norm2);
        result.push(item);
      }
      return result;
    };

    const atpItems = filterOneMatchPerPlayer(unique.filter((i) => i.tour === 'ATP'));
    const wtaItems = filterOneMatchPerPlayer(unique.filter((i) => i.tour === 'WTA'));

    atpItems.sort((a, b) => b.priority - a.priority);
    wtaItems.sort((a, b) => b.priority - a.priority);

    const selected = [...atpItems.slice(0, 10), ...wtaItems.slice(0, 10)];

    const detectSurface = (tournamentName: string): 'Hard' | 'Clay' | 'Grass' => {
      const t = tournamentName.toLowerCase();
      if (
        t.includes('wimbledon') ||
        t.includes('halle') ||
        t.includes("queen's") ||
        t.includes('queens') ||
        t.includes('eastbourne') ||
        t.includes('mallorca') ||
        t.includes('nottingham') ||
        t.includes('rosmalen') ||
        t.includes('stuttgart') ||
        t.includes('grass')
      ) {
        return 'Grass';
      }
      if (
        t.includes('roland garros') ||
        t.includes('french open') ||
        t.includes('madrid') ||
        t.includes('rome') ||
        t.includes('roma') ||
        t.includes('monte-carlo') ||
        t.includes('monte carlo') ||
        t.includes('montecarlo') ||
        t.includes('barcelona') ||
        t.includes('rio') ||
        t.includes('buenos aires') ||
        t.includes('estoril') ||
        t.includes('munich') ||
        t.includes('gstaad') ||
        t.includes('kitzbuhel') ||
        t.includes('kitzbühel') ||
        t.includes('hamburg') ||
        t.includes('bastad') ||
        t.includes('båstad') ||
        t.includes('cordoba') ||
        t.includes('córdoba') ||
        t.includes('marrakech') ||
        t.includes('clay')
      ) {
        return 'Clay';
      }
      if (
        t.includes('australian open') ||
        t.includes('us open') ||
        t.includes('indian wells') ||
        t.includes('miami') ||
        t.includes('atp finals') ||
        t.includes('paris') ||
        t.includes('basel') ||
        t.includes('vienna') ||
        t.includes('rotterdam') ||
        t.includes('dubai') ||
        t.includes('doha') ||
        t.includes('acapulco') ||
        t.includes('canada') ||
        t.includes('toronto') ||
        t.includes('montreal') ||
        t.includes('cincinnati') ||
        t.includes('shanghai') ||
        t.includes('china') ||
        t.includes('wuhan') ||
        t.includes('tokyo') ||
        t.includes('beijing') ||
        t.includes('hard')
      ) {
        return 'Hard';
      }
      return 'Hard';
    };

    const parsedMatches: TennisMatch[] = selected.map((item, idx) => {
      const matchState = item.state === 'in' ? 'live' : 'scheduled';
      const surface = detectSurface(item.tournamentName);

      const upcomingMs = item.date ? Date.parse(item.date) : NaN;
      const validUpcomingMs = Number.isFinite(upcomingMs) && upcomingMs > 0 ? upcomingMs : undefined;

      const player1 = buildRealPlayerProfile(
        item.n1,
        item.p1.athlete?.rank || undefined,
        surface,
        rankingsMap.get(item.n1.toLowerCase().trim()),
        tourneyLoadsMap.get(item.n1),
        validUpcomingMs
      );

      const player2 = buildRealPlayerProfile(
        item.n2,
        item.p2.athlete?.rank || undefined,
        surface,
        rankingsMap.get(item.n2.toLowerCase().trim()),
        tourneyLoadsMap.get(item.n2),
        validUpcomingMs
      );

      const sets1 = item.p1.linescores || [];
      const sets2 = item.p2.linescores || [];
      const sets = sets1.map((s: any, i: number) => ({
        p1: s.value !== undefined ? s.value : 0,
        p2: sets2[i]?.value !== undefined ? sets2[i].value : 0,
      }));

      let scheduledTime = item.isPostponed ? 'Pospuesto / Lluvia' : 'Próximamente';
      if (!item.isPostponed && item.date) {
        try {
          const matchDate = new Date(item.date);
          const diffMs = matchDate.getTime() - getRealNowMs();
          const diffHours = Math.round(diffMs / (1000 * 60 * 60));

          if (item.state === 'in') {
            scheduledTime = 'En directo ahora';
          } else if (diffHours <= 1 && diffHours >= 0) {
            scheduledTime = 'Comienza en menos de 1h';
          } else if (diffHours > 1 && diffHours < 12) {
            scheduledTime = `En ${diffHours} horas`;
          } else {
            scheduledTime = `Hoy / Próx.`;
          }
        } catch (e) {}
      }

      const match: TennisMatch = {
        id: `espn-${item.c.id || idx}`,
        tournament: item.tournamentName,
        tour: item.tour,
        category: item.tourCategory || (item.tour === 'WTA' ? 'WTA 1000' : 'ATP 1000'),
        surface,
        court: item.c.venue?.fullName || 'Pista Principal',
        round: item.detail?.includes('Final') ? 'Ronda Principal' : item.detail || 'Fase de Cuadro',
        status: matchState,
        scheduledTime,
        isoDate: item.date,
        isPostponed: item.isPostponed,
        statusDetail: item.isPostponed ? 'Pospuesto / Lluvia' : item.detail,
        dataSource: 'ESPN Live API',
        player1,
        player2,
        liveScore:
          matchState === 'live' && sets.length > 0
            ? {
                statusText: item.detail,
                currentSet: sets.length,
                sets,
                currentGame: { p1: '-', p2: '-' },
                servingPlayerId: player1.id,
              }
            : undefined,
        h2h: getTourH2H(player1, player2, surface),
        aiPrediction: {
          predictedWinnerId: player1.id,
          winProbability: 50,
          confidenceTier: 'moderate',
          expectedSets: '2 - 1',
          keyFactors: [],
          tacticalAnalysis: '',
          featureContributions: {},
        },
        userFeedback: 'pending',
      };

      return match;
    });

    const calculated = parsedMatches.map((m) => {
      const prediction = computeMatchPrediction(m, weights);
      return {
        ...m,
        dataQuality: prediction.dataQuality,
        aiPrediction: prediction,
      };
    });

    return {
      matches: sortMatchesByProbability(calculated),
      finishedResults: recentFinishedResults,
    };
  } catch (err) {
    console.warn('Error fetching ESPN tennis data directly:', err);
    return { matches: [], finishedResults: [] };
  }
}

export async function fetchUpcomingMatchesFromEspnDirect(
  weights: ModelWeights = DEFAULT_MODEL_WEIGHTS
): Promise<TennisMatch[]> {
  const res = await fetchUpcomingAndFinishedFromEspnDirect(weights);
  return res.matches;
}
