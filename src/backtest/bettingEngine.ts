/**
 * Backtesting Module - Betting Engine & Fractional Kelly Staking
 * Evaluates EV+, removes bookmaker overround, and manages bankroll with 1/4 Kelly.
 */

export interface BettingStrategyConfig {
  kellyFraction: number; // e.g. 0.25 (1/4 Kelly)
  minExpectedValue: number; // e.g. 0.042 (+4.2% edge)
  maxExpectedValue?: number; // e.g. 0.07 (+7.0% cap matching live oddsService)
  maxStakePercent: number; // e.g. 0.03 (max 3% of bankroll per bet)
  minOdds: number; // e.g. 1.25
  maxOdds: number; // e.g. 5.50
}

export const DEFAULT_BETTING_CONFIG: BettingStrategyConfig = {
  kellyFraction: 0.25,
  minExpectedValue: 0.042,
  maxExpectedValue: 0.07,
  maxStakePercent: 0.03,
  minOdds: 1.25,
  maxOdds: 5.50,
};

export class BettingEngine {
  private config: BettingStrategyConfig;
  private currentBankroll: number;
  private peakBankroll: number;
  private maxDrawdown: number = 0;

  constructor(initialBankroll: number = 1000, config?: Partial<BettingStrategyConfig>) {
    this.currentBankroll = initialBankroll;
    this.peakBankroll = initialBankroll;
    this.config = { ...DEFAULT_BETTING_CONFIG, ...(config || {}) };
  }

  public getBankroll(): number {
    return Math.round(this.currentBankroll * 100) / 100;
  }

  public getMaxDrawdown(): number {
    return Math.round(this.maxDrawdown * 1000) / 10;
  }

  /**
   * Removes bookmaker overround (vig) to get true implied probabilities
   */
  public removeVig(odds1: number, odds2: number): { fairOdds1: number; fairOdds2: number; margin: number } {
    const rawP1 = 1 / odds1;
    const rawP2 = 1 / odds2;
    const sum = rawP1 + rawP2; // e.g. 1.05 for 5% bookmaker margin
    const margin = sum - 1.0;

    const fairP1 = rawP1 / sum;
    const fairP2 = rawP2 / sum;

    return {
      fairOdds1: Math.round((1 / fairP1) * 100) / 100,
      fairOdds2: Math.round((1 / fairP2) * 100) / 100,
      margin: Math.round(margin * 1000) / 10,
    };
  }

  /**
   * Calculates Fractional Kelly fraction: f* = fraction * (b*p - q) / b
   */
  public calculateKellyFraction(prob: number, odds: number): number {
    if (odds <= 1.01 || prob <= 0 || prob >= 1) return 0;
    const b = odds - 1; // Net decimal odds
    const q = 1 - prob;
    const fullKelly = (b * prob - q) / b;

    if (fullKelly <= 0) return 0;

    // Apply fractional multiplier (e.g. 0.25 for 1/4 Kelly)
    const fractionalKelly = fullKelly * this.config.kellyFraction;

    // Cap at maximum stake threshold
    return Math.min(this.config.maxStakePercent, Math.max(0, fractionalKelly));
  }

  /**
   * Evaluates a betting opportunity for a match
   */
  public evaluateBet(
    p1Prob: number,
    p2Prob: number,
    odds1: number,
    odds2: number,
    p1Won: boolean,
    isRetired: boolean
  ): {
    hasValue: boolean;
    valueSide: 'P1' | 'P2' | null;
    chosenOdds: number;
    chosenProb: number;
    stakeUnits: number;
    profitUnits: number;
    ev: number;
    bankrollBefore: number;
    bankrollAfter: number;
    won: boolean;
  } {
    const ev1 = p1Prob * odds1 - 1;
    const ev2 = p2Prob * odds2 - 1;
    const maxEv = this.config.maxExpectedValue ?? 0.07;

    let valueSide: 'P1' | 'P2' | null = null;
    let chosenOdds = 0;
    let chosenProb = 0;
    let bestEv = 0;

    // Check Player 1
    if (
      ev1 >= this.config.minExpectedValue &&
      ev1 <= maxEv &&
      odds1 >= this.config.minOdds &&
      odds1 <= this.config.maxOdds &&
      ev1 >= ev2
    ) {
      valueSide = 'P1';
      chosenOdds = odds1;
      chosenProb = p1Prob;
      bestEv = ev1;
    }
    // Check Player 2
    else if (
      ev2 >= this.config.minExpectedValue &&
      ev2 <= maxEv &&
      odds2 >= this.config.minOdds &&
      odds2 <= this.config.maxOdds
    ) {
      valueSide = 'P2';
      chosenOdds = odds2;
      chosenProb = p2Prob;
      bestEv = ev2;
    }

    if (!valueSide) {
      return {
        hasValue: false,
        valueSide: null,
        chosenOdds: 0,
        chosenProb: 0,
        stakeUnits: 0,
        profitUnits: 0,
        ev: 0,
        bankrollBefore: this.currentBankroll,
        bankrollAfter: this.currentBankroll,
        won: false,
      };
    }

    const kellyFrac = this.calculateKellyFraction(chosenProb, chosenOdds);
    const stakeUnits = Math.round(this.currentBankroll * kellyFrac * 100) / 100;

    if (stakeUnits <= 0) {
      return {
        hasValue: false,
        valueSide: null,
        chosenOdds: 0,
        chosenProb: 0,
        stakeUnits: 0,
        profitUnits: 0,
        ev: bestEv,
        bankrollBefore: this.currentBankroll,
        bankrollAfter: this.currentBankroll,
        won: false,
      };
    }

    const bankrollBefore = this.currentBankroll;

    // Outcome determination
    const betWon = (valueSide === 'P1' && p1Won) || (valueSide === 'P2' && !p1Won);

    let profitUnits = 0;
    if (isRetired) {
      // Void match rule: stake refunded with zero profit/loss
      profitUnits = 0;
    } else if (betWon) {
      profitUnits = Math.round(stakeUnits * (chosenOdds - 1) * 100) / 100;
      this.currentBankroll += profitUnits;
    } else {
      profitUnits = -stakeUnits;
      this.currentBankroll -= stakeUnits;
    }

    // Update peak bankroll and drawdown
    if (this.currentBankroll > this.peakBankroll) {
      this.peakBankroll = this.currentBankroll;
    } else {
      const dd = (this.peakBankroll - this.currentBankroll) / this.peakBankroll;
      if (dd > this.maxDrawdown) {
        this.maxDrawdown = dd;
      }
    }

    return {
      hasValue: true,
      valueSide,
      chosenOdds,
      chosenProb,
      stakeUnits,
      profitUnits,
      ev: Math.round(bestEv * 1000) / 10,
      bankrollBefore,
      bankrollAfter: this.currentBankroll,
      won: betWon,
    };
  }
}
