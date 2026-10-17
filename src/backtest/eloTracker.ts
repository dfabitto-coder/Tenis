/**
 * Backtesting Module - Elo Rating Tracker
 * Implements standard competitive Elo with surface-specific tracking and tournament K-factor weighting.
 */

export const BASELINE_ELO = 1500;

export interface PlayerEloRecord {
  overall: number;
  hard: number;
  clay: number;
  grass: number;
  carpet: number;
  matchesPlayed: number;
}

export class EloTracker {
  private players: Map<string, PlayerEloRecord> = new Map();

  public getOrCreate(name: string): PlayerEloRecord {
    let rec = this.players.get(name);
    if (!rec) {
      rec = {
        overall: BASELINE_ELO,
        hard: BASELINE_ELO,
        clay: BASELINE_ELO,
        grass: BASELINE_ELO,
        carpet: BASELINE_ELO,
        matchesPlayed: 0,
      };
      this.players.set(name, rec);
    }
    return rec;
  }

  public getSurfaceElo(name: string, surface: 'Hard' | 'Clay' | 'Grass' | 'Carpet'): number {
    const rec = this.getOrCreate(name);
    switch (surface) {
      case 'Clay': return rec.clay;
      case 'Grass': return rec.grass;
      case 'Carpet': return rec.carpet;
      case 'Hard':
      default:
        return rec.hard;
    }
  }

  public getOverallElo(name: string): number {
    return this.getOrCreate(name).overall;
  }

  /**
   * Expected probability using standard logistic Elo formula
   */
  public expectedScore(ratingA: number, ratingB: number): number {
    return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  }

  /**
   * Determines K-factor based on tournament significance and player experience
   */
  private getKFactor(round?: string, tournament?: string, matchesPlayed: number = 20): number {
    let k = 24;
    const t = (tournament || '').toLowerCase();
    if (t.includes('slam') || t.includes('wimbledon') || t.includes('us open') || t.includes('roland') || t.includes('australian open')) {
      k = 40;
    } else if (t.includes('1000') || t.includes('masters')) {
      k = 32;
    }

    // Players with fewer than 25 recorded matches have higher volatility
    if (matchesPlayed < 25) {
      k *= 1.4;
    }

    return k;
  }

  /**
   * Updates Elo ratings following a match
   */
  public recordMatch(
    winner: string,
    loser: string,
    surface: 'Hard' | 'Clay' | 'Grass' | 'Carpet',
    tournament?: string,
    round?: string,
    isRetired: boolean = false
  ): { winnerDelta: number; loserDelta: number } {
    const p1 = this.getOrCreate(winner);
    const p2 = this.getOrCreate(loser);

    // If retired early, dampen Elo impact by 50%
    const retirementDampener = isRetired ? 0.5 : 1.0;

    const kOverall = this.getKFactor(round, tournament, Math.min(p1.matchesPlayed, p2.matchesPlayed)) * retirementDampener;
    const kSurface = kOverall * 0.9;

    // Overall update
    const expWinOverall = this.expectedScore(p1.overall, p2.overall);
    const overallDelta = kOverall * (1 - expWinOverall);
    p1.overall = Math.round((p1.overall + overallDelta) * 10) / 10;
    p2.overall = Math.round((p2.overall - overallDelta) * 10) / 10;

    // Surface update
    const surfKey = surface.toLowerCase() as 'hard' | 'clay' | 'grass' | 'carpet';
    const p1Surf = p1[surfKey] ?? BASELINE_ELO;
    const p2Surf = p2[surfKey] ?? BASELINE_ELO;
    const expWinSurf = this.expectedScore(p1Surf, p2Surf);
    const surfDelta = kSurface * (1 - expWinSurf);

    p1[surfKey] = Math.round((p1Surf + surfDelta) * 10) / 10;
    p2[surfKey] = Math.round((p2Surf - surfDelta) * 10) / 10;

    p1.matchesPlayed++;
    p2.matchesPlayed++;

    return { winnerDelta: overallDelta, loserDelta: -overallDelta };
  }
}
