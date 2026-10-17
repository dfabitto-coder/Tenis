/**
 * Backtesting Module - Feature Engineering Pipeline
 * Computes features strictly chronologically without data leakage.
 */

import { NormalizedMatch, MatchFeatures } from './types';
import { EloTracker, BASELINE_ELO } from './eloTracker';

interface PlayerStateInternal {
  name: string;
  matchesPlayed: number;
  careerWins: number;
  surfaceWins: Record<'Hard' | 'Clay' | 'Grass' | 'Carpet', number>;
  surfaceMatches: Record<'Hard' | 'Clay' | 'Grass' | 'Carpet', number>;
  recentForm: boolean[]; // Array of booleans: true = win, false = loss (max 10)
  lastMatchDate: Date | null;
}

export class FeaturePipeline {
  private eloTracker: EloTracker = new EloTracker();
  private players: Map<string, PlayerStateInternal> = new Map();
  // Key: "PlayerA_vs_PlayerB" sorted alphabetically -> { pAWins, pBWins, pASurfWins, pBSurfWins }
  private h2hMap: Map<string, { [player: string]: { overall: number; bySurface: Record<string, number> } }> = new Map();

  private getPlayer(name: string): PlayerStateInternal {
    let p = this.players.get(name);
    if (!p) {
      p = {
        name,
        matchesPlayed: 0,
        careerWins: 0,
        surfaceWins: { Hard: 0, Clay: 0, Grass: 0, Carpet: 0 },
        surfaceMatches: { Hard: 0, Clay: 0, Grass: 0, Carpet: 0 },
        recentForm: [],
        lastMatchDate: null,
      };
      this.players.set(name, p);
    }
    return p;
  }

  private getH2H(p1: string, p2: string, surface: string) {
    const key = [p1, p2].sort().join(':::');
    const rec = this.h2hMap.get(key);
    if (!rec) {
      return { p1Overall: 0, p2Overall: 0, p1Surface: 0, p2Surface: 0 };
    }
    const p1Stats = rec[p1] || { overall: 0, bySurface: {} };
    const p2Stats = rec[p2] || { overall: 0, bySurface: {} };
    return {
      p1Overall: p1Stats.overall || 0,
      p2Overall: p2Stats.overall || 0,
      p1Surface: p1Stats.bySurface[surface] || 0,
      p2Surface: p2Stats.bySurface[surface] || 0,
    };
  }

  /**
   * STEP 1: Compute features for match strictly BEFORE it takes place
   */
  public extractFeatures(match: NormalizedMatch): MatchFeatures {
    const { player1, player2, surface, p1Rank, p2Rank, date } = match;

    const p1State = this.getPlayer(player1);
    const p2State = this.getPlayer(player2);

    // 1. Elo features
    const p1OverallElo = this.eloTracker.getOverallElo(player1);
    const p2OverallElo = this.eloTracker.getOverallElo(player2);
    const overallEloAdv = Math.max(-1, Math.min(1, (p1OverallElo - p2OverallElo) / 350));

    const p1SurfaceElo = this.eloTracker.getSurfaceElo(player1, surface);
    const p2SurfaceElo = this.eloTracker.getSurfaceElo(player2, surface);
    const surfaceEloAdv = Math.max(-1, Math.min(1, (p1SurfaceElo - p2SurfaceElo) / 300));

    // 2. Recent form (last 10 matches)
    const p1FormWins = p1State.recentForm.filter(Boolean).length;
    const p1FormTotal = p1State.recentForm.length;
    const p1FormRate = p1FormTotal > 0 ? p1FormWins / p1FormTotal : 0.55;

    const p2FormWins = p2State.recentForm.filter(Boolean).length;
    const p2FormTotal = p2State.recentForm.length;
    const p2FormRate = p2FormTotal > 0 ? p2FormWins / p2FormTotal : 0.55;
    const recentFormAdv = Math.max(-1, Math.min(1, (p1FormRate - p2FormRate) * 1.5));

    // 3. Head-to-Head
    const h2h = this.getH2H(player1, player2, surface);
    let h2hAdv = 0;
    const surfTotal = h2h.p1Surface + h2h.p2Surface;
    if (surfTotal > 0) {
      h2hAdv = (h2h.p1Surface - h2h.p2Surface) / surfTotal;
    } else {
      const allTotal = h2h.p1Overall + h2h.p2Overall;
      if (allTotal > 0) {
        h2hAdv = ((h2h.p1Overall - h2h.p2Overall) / allTotal) * 0.75;
      }
    }

    // 4. Rest days
    const getDaysDiff = (lastDate: Date | null): number => {
      if (!lastDate) return 3; // Baseline default
      const diffMs = date.getTime() - lastDate.getTime();
      const days = Math.round(diffMs / (1000 * 60 * 60 * 24));
      return Math.max(0, Math.min(30, days));
    };
    const p1Rest = getDaysDiff(p1State.lastMatchDate);
    const p2Rest = getDaysDiff(p2State.lastMatchDate);
    // Ideal rest is 2-4 days; > 20 days indicates rust/inactivity
    const restScore = (r: number) => (r >= 2 && r <= 6 ? 1 : r < 2 ? 0.3 : 0.6);
    const restDaysAdv = Math.max(-1, Math.min(1, (restScore(p1Rest) - restScore(p2Rest)) * 1.2));

    // 5. Surface historical win rate
    const p1SurfPlayed = p1State.surfaceMatches[surface] || 0;
    const p1SurfRate = p1SurfPlayed >= 5 ? (p1State.surfaceWins[surface] || 0) / p1SurfPlayed : 0.5;

    const p2SurfPlayed = p2State.surfaceMatches[surface] || 0;
    const p2SurfRate = p2SurfPlayed >= 5 ? (p2State.surfaceWins[surface] || 0) / p2SurfPlayed : 0.5;
    const surfaceWinRateAdv = Math.max(-1, Math.min(1, (p1SurfRate - p2SurfRate) * 2));

    // 6. Ranking Differential (Logarithmic)
    const r1 = p1Rank > 0 ? p1Rank : 100;
    const r2 = p2Rank > 0 ? p2Rank : 100;
    const rankAdv = Math.max(-1, Math.min(1, (Math.log(r2) - Math.log(r1)) / Math.log(10)));

    return {
      p1OverallElo,
      p2OverallElo,
      overallEloAdv,
      p1SurfaceElo,
      p2SurfaceElo,
      surfaceEloAdv,
      p1FormWinRate: p1FormRate,
      p2FormWinRate: p2FormRate,
      recentFormAdv,
      h2hP1Wins: h2h.p1Overall,
      h2hP2Wins: h2h.p2Overall,
      h2hSurfaceP1Wins: h2h.p1Surface,
      h2hSurfaceP2Wins: h2h.p2Surface,
      h2hAdv,
      p1RestDays: p1Rest,
      p2RestDays: p2Rest,
      restDaysAdv,
      p1SurfaceWinRate: p1SurfRate,
      p2SurfaceWinRate: p2SurfRate,
      surfaceWinRateAdv,
      p1Rank: r1,
      p2Rank: r2,
      rankAdv,
    };
  }

  /**
   * STEP 2: Update states strictly AFTER match is resolved
   */
  public updateStateAfterMatch(match: NormalizedMatch): void {
    const { winner, loser, surface, tournament, round, isRetired, date } = match;

    const pWin = this.getPlayer(winner);
    const pLose = this.getPlayer(loser);

    // 1. Elo update
    this.eloTracker.recordMatch(winner, loser, surface, tournament, round, isRetired);

    // 2. Form update (max 10 matches)
    pWin.recentForm.push(true);
    if (pWin.recentForm.length > 10) pWin.recentForm.shift();

    pLose.recentForm.push(false);
    if (pLose.recentForm.length > 10) pLose.recentForm.shift();

    // 3. Career & Surface records
    pWin.matchesPlayed++;
    pWin.careerWins++;
    pWin.surfaceMatches[surface] = (pWin.surfaceMatches[surface] || 0) + 1;
    pWin.surfaceWins[surface] = (pWin.surfaceWins[surface] || 0) + 1;
    pWin.lastMatchDate = date;

    pLose.matchesPlayed++;
    pLose.surfaceMatches[surface] = (pLose.surfaceMatches[surface] || 0) + 1;
    pLose.lastMatchDate = date;

    // 4. H2H update
    const h2hKey = [winner, loser].sort().join(':::');
    let rec = this.h2hMap.get(h2hKey);
    if (!rec) {
      rec = {
        [winner]: { overall: 0, bySurface: {} },
        [loser]: { overall: 0, bySurface: {} },
      };
      this.h2hMap.set(h2hKey, rec);
    }
    if (!rec[winner]) rec[winner] = { overall: 0, bySurface: {} };
    if (!rec[loser]) rec[loser] = { overall: 0, bySurface: {} };

    rec[winner].overall++;
    rec[winner].bySurface[surface] = (rec[winner].bySurface[surface] || 0) + 1;
  }
}
