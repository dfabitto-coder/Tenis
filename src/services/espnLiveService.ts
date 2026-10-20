import { TennisMatch, CourtConditions, ModelWeights, FinishedMatchResult } from '../types/tennis.js';
import { computeMatchPrediction, sortMatchesByProbability, DEFAULT_MODEL_WEIGHTS } from '../utils/supervisedEngine.js';
import { buildRealPlayerProfile, getTourH2H, TOUR_PLAYERS_STATS } from './playerStatsService.js';

// In-memory cache for ESPN live rankings
let cachedRankingsMap: Map<string, { rank: number; points: number; country: string; countryCode: string; headshot?: string }> | null = null;
let lastRankingsFetch = 0;

export async function fetchLiveEspnRankings(): Promise<Map<string, { rank: number; points: number; country: string; countryCode: string; headshot?: string }>> {
  const now = Date.now();
  if (cachedRankingsMap && now - lastRankingsFetch < 1000 * 60 * 30) {
    return cachedRankingsMap;
  }

  const map = new Map<string, { rank: number; points: number; country: string; countryCode: string; headshot?: string }>();

  try {
    const [atpRes, wtaRes] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/atp/rankings').catch(() => null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/wta/rankings').catch(() => null),
    ]);

    if (atpRes && atpRes.ok) {
      const atpData = await atpRes.json();
      atpData?.rankings?.[0]?.ranks?.forEach((item: any) => {
        const name = item.athlete?.displayName;
        if (name) {
          map.set(name.toLowerCase().trim(), {
            rank: item.current || 50,
            points: item.points || 1000,
            country: item.athlete?.birthPlace?.summary || item.athlete?.citizenshipCountry || 'ATP Tour',
            countryCode: (item.athlete?.citizenshipCountry || 'INT').toUpperCase().slice(0, 3),
            headshot: item.athlete?.headshot,
          });
        }
      });
    }

    if (wtaRes && wtaRes.ok) {
      const wtaData = await wtaRes.json();
      wtaData?.rankings?.[0]?.ranks?.forEach((item: any) => {
        const name = item.athlete?.displayName;
        if (name) {
          map.set(name.toLowerCase().trim(), {
            rank: item.current || 50,
            points: item.points || 1000,
            country: item.athlete?.birthPlace?.summary || item.athlete?.citizenshipCountry || 'WTA Tour',
            countryCode: (item.athlete?.citizenshipCountry || 'INT').toUpperCase().slice(0, 3),
            headshot: item.athlete?.headshot,
          });
        }
      });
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
    const [atpRes, wtaRes, rankingsMap] = await Promise.all([
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard').catch(() => null),
      fetch('https://site.api.espn.com/apis/site/v2/sports/tennis/wta/scoreboard').catch(() => null),
      fetchLiveEspnRankings().catch(() => new Map()),
    ]);

    const atpData = atpRes && atpRes.ok ? await atpRes.json() : null;
    const wtaData = wtaRes && wtaRes.ok ? await wtaRes.json() : null;

    const rawCompetitions: any[] = [];
    const recentFinishedResults: FinishedMatchResult[] = [];
    const tourneyLoadsMap = new Map<string, { matches: number; sets: number; hours: number }>();
    const nowTimestamp = Date.now();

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
            const n1 = p1?.athlete?.displayName;
            const n2 = p2?.athlete?.displayName;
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
              const winnerComp = c.competitors?.find((comp: any) => comp.winner === true);
              const isRet =
                detailStr.toLowerCase().includes('ret') ||
                detailStr.toLowerCase().includes('w/o') ||
                detailStr.toLowerCase().includes('walkover') ||
                detailStr.toLowerCase().includes('def.');

              if (winnerComp?.athlete?.displayName) {
                recentFinishedResults.push({
                  p1Name: n1,
                  p2Name: n2,
                  winnerName: winnerComp.athlete.displayName,
                  isRetired: isRet,
                  score: detailStr || 'Final',
                });
              }

              const matchTime = new Date(c.date).getTime();
              if (nowTimestamp - matchTime <= 3 * 24 * 60 * 60 * 1000) {
                const sets1 = p1.linescores?.length || 2;
                const sets2 = p2.linescores?.length || 2;
                const totalSets = Math.max(sets1, sets2);
                const estHours = totalSets >= 3 ? 2.5 : 1.4;

                const cur1 = tourneyLoadsMap.get(n1) || { matches: 0, sets: 0, hours: 0 };
                tourneyLoadsMap.set(n1, {
                  matches: cur1.matches + 1,
                  sets: cur1.sets + totalSets,
                  hours: cur1.hours + estHours,
                });

                const cur2 = tourneyLoadsMap.get(n2) || { matches: 0, sets: 0, hours: 0 };
                tourneyLoadsMap.set(n2, {
                  matches: cur2.matches + 1,
                  sets: cur2.sets + totalSets,
                  hours: cur2.hours + estHours,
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

    if (atpData?.events) processEvents(atpData.events, 'ATP');
    if (wtaData?.events) processEvents(wtaData.events, 'WTA');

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

    const parsedMatches: TennisMatch[] = selected.map((item, idx) => {
      const matchState = item.state === 'in' ? 'live' : 'scheduled';
      const surface =
        item.tournamentName.includes('Shanghai') ||
        item.tournamentName.includes('China') ||
        item.tournamentName.includes('Wuhan') ||
        item.tournamentName.includes('Hard')
          ? 'Hard'
          : 'Clay';

      const player1 = buildRealPlayerProfile(
        item.n1,
        item.p1.athlete?.rank || 25,
        surface,
        rankingsMap.get(item.n1.toLowerCase().trim()),
        tourneyLoadsMap.get(item.n1)
      );

      const player2 = buildRealPlayerProfile(
        item.n2,
        item.p2.athlete?.rank || 40,
        surface,
        rankingsMap.get(item.n2.toLowerCase().trim()),
        tourneyLoadsMap.get(item.n2)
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
          const diffMs = matchDate.getTime() - Date.now();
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

      const courtConditions: CourtConditions = {
        paceIndex: item.tournamentName.includes('Shanghai') ? 'Rápida (CPI > 40)' : 'Media (CPI 35-40)',
        isIndoor: false,
        altitudeMeters: item.tournamentName.includes('Shanghai') ? 4 : 50,
        weatherSummary: 'Despejado 21°C • Humedad 55% • Viento moderado',
      };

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
        courtConditions,
        liveScore:
          matchState === 'live' && sets.length > 0
            ? {
                statusText: item.detail,
                currentSet: sets.length,
                sets,
                currentGame: { p1: '30', p2: '40' },
                servingPlayerId: player1.id,
              }
            : undefined,
        h2h: getTourH2H(player1, player2, surface),
        aiPrediction: {
          predictedWinnerId: player1.id,
          winProbability: 70,
          confidenceTier: 'medium',
          expectedSets: '2 - 0',
          keyFactors: [],
          tacticalAnalysis: '',
          featureContributions: {
            h2hSurface: 16,
            fatigueRest: 14,
            returnPressure: 13,
            serveMetrics: 12,
            surfaceWinRate: 12,
            ranking: 11,
            handMatchup: 5,
            courtPace: 5,
            tournamentStakes: 4,
          },
        },
        userFeedback: 'pending',
      };

      return match;
    });

    const calculated = parsedMatches.map((m) => ({
      ...m,
      aiPrediction: computeMatchPrediction(m, weights),
    }));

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
