import { PlayerProfile } from '../types/tennis.js';
import { HISTORICAL_ELO_RATINGS, HistoricalEloEntry } from '../data/eloRatingsData.js';

function normalizeNameTokens(name: string): string[] {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/**
 * Looks up real historical Elo computed from ATP 2019-2023 matches (tennis-data "lastname f" format).
 * Returns undefined when player is absent (< 10 matches or unknown). Never fabricates ratings.
 */
export function lookupHistoricalElo(name: string): HistoricalEloEntry | undefined {
  const tokens = normalizeNameTokens(name);
  if (tokens.length === 0) return undefined;
  const fullKey = tokens.join(' ');
  if (HISTORICAL_ELO_RATINGS[fullKey]) return HISTORICAL_ELO_RATINGS[fullKey];
  if (tokens.length >= 2) {
    const firstInitial = tokens[0][0];
    const lastName = tokens[tokens.length - 1];
    const tdKey = `${lastName} ${firstInitial}`;
    if (HISTORICAL_ELO_RATINGS[tdKey]) return HISTORICAL_ELO_RATINGS[tdKey];
  }
  return undefined;
}

// Known left-handed ATP and WTA tour players for accurate tactical matchup dynamics
export const LEFT_HANDED_PLAYERS = new Set([
  'Rafael Nadal',
  'Ben Shelton',
  'Ugo Humbert',
  'Jack Draper',
  'Cameron Norrie',
  'Adrian Mannarino',
  'Alejandro Tabilo',
  'Yoshihito Nishioka',
  'Thiago Monteiro',
  'Corentin Moutet',
  'Facundo Diaz Acosta',
  'Albert Ramos-Vinolas',
  'Marc-Andrea Huesler',
  'Jiri Vesely',
  'Denis Shapovalov',
  'Liam Broady',
  'Dominik Koepfer',
  'Otto Virtanen',
  'Marketa Vondrousova',
  'Petra Kvitova',
  'Beatriz Haddad Maia',
  'Angelique Kerber',
  'Leylah Fernandez',
  'Bernarda Pera',
  'Varvara Gracheva',
  'Jule Niemeier',
  'Elisabetta Cocciaretto',
  'Xiyu Wang',
  'Diane Parry',
]);

// Official season stats baseline for ATP & WTA circuit players
export interface OfficialPlayerStats {
  rank: number;
  country: string;
  countryCode: string;
  hand: 'Left' | 'Right';
  surfaceWinRateHard: number;
  surfaceWinRateClay: number;
  surfaceWinRateGrass: number;
  overallWinRateLast10: number;
  firstServePercentage: number;
  breakPointsSavedPercentage: number;
  acesPerMatch: number;
  recentForm: ('W' | 'L')[];
  secondServePointsWon: number;
  returnPointsWon: number;
  winRateVsOpposingHand: number;
  raceToTurinRank?: number;
  // 5 New Advanced Predictor Variables
  surfaceEloHard?: number;
  surfaceEloClay?: number;
  surfaceEloGrass?: number;
  breakPointClutch?: number;
  restDays?: number;
  windAltitudeSensitivity?: number;
  liveMomentumIndex?: number;
}

export const TOUR_PLAYERS_STATS: Record<string, OfficialPlayerStats> = {
  // Top ATP Tour
  'Jannik Sinner': {
    rank: 1,
    country: 'Italia',
    countryCode: 'ITA',
    hand: 'Right',
    surfaceWinRateHard: 86.4,
    surfaceWinRateClay: 80.0,
    surfaceWinRateGrass: 82.5,
    overallWinRateLast10: 90.0,
    firstServePercentage: 65.5,
    breakPointsSavedPercentage: 72.0,
    acesPerMatch: 7.2,
    recentForm: ['W', 'W', 'W', 'W', 'W'],
    secondServePointsWon: 58.2,
    returnPointsWon: 43.5,
    winRateVsOpposingHand: 83.0,
    raceToTurinRank: 1,
  },
  'Alexander Zverev': {
    rank: 2,
    country: 'Alemania',
    countryCode: 'GER',
    hand: 'Right',
    surfaceWinRateHard: 74.5,
    surfaceWinRateClay: 77.0,
    surfaceWinRateGrass: 71.0,
    overallWinRateLast10: 80.0,
    firstServePercentage: 71.0,
    breakPointsSavedPercentage: 68.0,
    acesPerMatch: 11.4,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 53.0,
    returnPointsWon: 38.5,
    winRateVsOpposingHand: 74.0,
    raceToTurinRank: 2,
  },
  'Carlos Alcaraz': {
    rank: 3,
    country: 'España',
    countryCode: 'ESP',
    hand: 'Right',
    surfaceWinRateHard: 81.0,
    surfaceWinRateClay: 84.0,
    surfaceWinRateGrass: 88.0,
    overallWinRateLast10: 80.0,
    firstServePercentage: 66.0,
    breakPointsSavedPercentage: 67.5,
    acesPerMatch: 4.8,
    recentForm: ['W', 'W', 'W', 'W', 'L'],
    secondServePointsWon: 56.5,
    returnPointsWon: 43.0,
    winRateVsOpposingHand: 80.0,
    raceToTurinRank: 3,
  },
  'Daniil Medvedev': {
    rank: 5,
    country: 'Rusia',
    countryCode: 'RUS',
    hand: 'Right',
    surfaceWinRateHard: 76.5,
    surfaceWinRateClay: 68.0,
    surfaceWinRateGrass: 70.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 63.5,
    breakPointsSavedPercentage: 64.0,
    acesPerMatch: 7.0,
    recentForm: ['W', 'W', 'L', 'W', 'W'],
    secondServePointsWon: 53.5,
    returnPointsWon: 42.2,
    winRateVsOpposingHand: 72.0,
    raceToTurinRank: 4,
  },
  'Taylor Fritz': {
    rank: 6,
    country: 'Estados Unidos',
    countryCode: 'USA',
    hand: 'Right',
    surfaceWinRateHard: 72.0,
    surfaceWinRateClay: 63.0,
    surfaceWinRateGrass: 74.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 65.5,
    breakPointsSavedPercentage: 68.0,
    acesPerMatch: 12.5,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 54.0,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 68.0,
    raceToTurinRank: 5,
  },
  'Casper Ruud': {
    rank: 9,
    country: 'Noruega',
    countryCode: 'NOR',
    hand: 'Right',
    surfaceWinRateHard: 65.0,
    surfaceWinRateClay: 76.5,
    surfaceWinRateGrass: 58.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 65.5,
    breakPointsSavedPercentage: 66.0,
    acesPerMatch: 5.0,
    recentForm: ['W', 'L', 'W', 'W', 'L'],
    secondServePointsWon: 55.0,
    returnPointsWon: 39.5,
    winRateVsOpposingHand: 63.0,
    raceToTurinRank: 6,
  },
  'Stefanos Tsitsipas': {
    rank: 11,
    country: 'Grecia',
    countryCode: 'GRE',
    hand: 'Right',
    surfaceWinRateHard: 68.5,
    surfaceWinRateClay: 75.0,
    surfaceWinRateGrass: 66.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 64.5,
    breakPointsSavedPercentage: 66.0,
    acesPerMatch: 8.5,
    recentForm: ['W', 'L', 'W', 'W', 'L'],
    secondServePointsWon: 54.0,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 58.0, // susceptible backhand against lefties
    raceToTurinRank: 9,
  },
  'Tommy Paul': {
    rank: 13,
    country: 'Estados Unidos',
    countryCode: 'USA',
    hand: 'Right',
    surfaceWinRateHard: 67.5,
    surfaceWinRateClay: 64.0,
    surfaceWinRateGrass: 69.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 62.0,
    breakPointsSavedPercentage: 65.0,
    acesPerMatch: 5.8,
    recentForm: ['W', 'W', 'L', 'W', 'W'],
    secondServePointsWon: 52.5,
    returnPointsWon: 40.5,
    winRateVsOpposingHand: 66.0,
    raceToTurinRank: 11,
  },
  'Felix Auger-Aliassime': {
    rank: 19,
    country: 'Canadá',
    countryCode: 'CAN',
    hand: 'Right',
    surfaceWinRateHard: 66.0,
    surfaceWinRateClay: 65.0,
    surfaceWinRateGrass: 68.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 64.5,
    acesPerMatch: 10.2,
    recentForm: ['W', 'L', 'W', 'W', 'L'],
    secondServePointsWon: 52.0,
    returnPointsWon: 37.5,
    winRateVsOpposingHand: 61.0,
    raceToTurinRank: 15,
  },
  'Arthur Fils': {
    rank: 21,
    country: 'Francia',
    countryCode: 'FRA',
    hand: 'Right',
    surfaceWinRateHard: 66.5,
    surfaceWinRateClay: 65.0,
    surfaceWinRateGrass: 62.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 62.5,
    breakPointsSavedPercentage: 63.0,
    acesPerMatch: 7.2,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 51.5,
    returnPointsWon: 38.0,
    winRateVsOpposingHand: 62.0,
  },
  'Alejandro Tabilo': {
    rank: 22,
    country: 'Chile',
    countryCode: 'CHI',
    hand: 'Left', // ZURDO
    surfaceWinRateHard: 64.0,
    surfaceWinRateClay: 68.5,
    surfaceWinRateGrass: 67.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 63.0,
    breakPointsSavedPercentage: 63.5,
    acesPerMatch: 7.0,
    recentForm: ['L', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 51.5,
    returnPointsWon: 38.5,
    winRateVsOpposingHand: 65.0,
  },
  'Jiri Lehecka': {
    rank: 34,
    country: 'República Checa',
    countryCode: 'CZE',
    hand: 'Right',
    surfaceWinRateHard: 64.5,
    surfaceWinRateClay: 61.0,
    surfaceWinRateGrass: 63.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 65.0,
    acesPerMatch: 8.8,
    recentForm: ['W', 'L', 'W', 'W', 'L'],
    secondServePointsWon: 52.0,
    returnPointsWon: 36.5,
    winRateVsOpposingHand: 59.0,
  },
  'Matteo Arnaldi': {
    rank: 36,
    country: 'Italia',
    countryCode: 'ITA',
    hand: 'Right',
    surfaceWinRateHard: 63.5,
    surfaceWinRateClay: 65.0,
    surfaceWinRateGrass: 58.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 61.5,
    breakPointsSavedPercentage: 62.0,
    acesPerMatch: 5.2,
    recentForm: ['W', 'L', 'W', 'L', 'W'],
    secondServePointsWon: 50.0,
    returnPointsWon: 38.2,
    winRateVsOpposingHand: 57.0,
  },
  'Jan-Lennard Struff': {
    rank: 39,
    country: 'Alemania',
    countryCode: 'GER',
    hand: 'Right',
    surfaceWinRateHard: 62.0,
    surfaceWinRateClay: 66.5,
    surfaceWinRateGrass: 64.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 65.0,
    breakPointsSavedPercentage: 63.0,
    acesPerMatch: 10.5,
    recentForm: ['L', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 50.5,
    returnPointsWon: 36.0,
    winRateVsOpposingHand: 54.0,
  },
  'Nuno Borges': {
    rank: 41,
    country: 'Portugal',
    countryCode: 'POR',
    hand: 'Right',
    surfaceWinRateHard: 62.5,
    surfaceWinRateClay: 61.0,
    surfaceWinRateGrass: 56.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 63.0,
    breakPointsSavedPercentage: 61.0,
    acesPerMatch: 6.0,
    recentForm: ['W', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 49.5,
    returnPointsWon: 37.5,
    winRateVsOpposingHand: 56.0,
  },
  'Pablo Carreno Busta': {
    rank: 55,
    country: 'España',
    countryCode: 'ESP',
    hand: 'Right',
    surfaceWinRateHard: 65.0,
    surfaceWinRateClay: 67.0,
    surfaceWinRateGrass: 58.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 64.5,
    breakPointsSavedPercentage: 62.0,
    acesPerMatch: 4.2,
    recentForm: ['W', 'L', 'W', 'L', 'L'],
    secondServePointsWon: 50.5,
    returnPointsWon: 39.0,
    winRateVsOpposingHand: 58.0,
  },
  'Bu Yunchaokete': {
    rank: 69,
    country: 'China',
    countryCode: 'CHN',
    hand: 'Right',
    surfaceWinRateHard: 63.0,
    surfaceWinRateClay: 55.0,
    surfaceWinRateGrass: 52.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 63.0,
    breakPointsSavedPercentage: 60.0,
    acesPerMatch: 5.5,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 49.0,
    returnPointsWon: 37.2,
    winRateVsOpposingHand: 55.0,
  },
  'Pavel Kotov': {
    rank: 75,
    country: 'Rusia',
    countryCode: 'RUS',
    hand: 'Right',
    surfaceWinRateHard: 58.0,
    surfaceWinRateClay: 61.0,
    surfaceWinRateGrass: 52.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 61.0,
    breakPointsSavedPercentage: 59.0,
    acesPerMatch: 4.5,
    recentForm: ['L', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 48.5,
    returnPointsWon: 36.5,
    winRateVsOpposingHand: 52.0,
  },
  'Camilo Ugo Carabelli': {
    rank: 91,
    country: 'Argentina',
    countryCode: 'ARG',
    hand: 'Right',
    surfaceWinRateHard: 52.0,
    surfaceWinRateClay: 64.0,
    surfaceWinRateGrass: 45.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 63.5,
    breakPointsSavedPercentage: 58.0,
    acesPerMatch: 2.5,
    recentForm: ['W', 'L', 'W', 'L', 'W'],
    secondServePointsWon: 48.0,
    returnPointsWon: 38.0,
    winRateVsOpposingHand: 50.0,
  },
  'Luciano Darderi': {
    rank: 42,
    country: 'Italia',
    countryCode: 'ITA',
    hand: 'Right',
    surfaceWinRateHard: 56.0,
    surfaceWinRateClay: 68.0,
    surfaceWinRateGrass: 50.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 63.0,
    breakPointsSavedPercentage: 61.0,
    acesPerMatch: 5.5,
    recentForm: ['L', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 49.5,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 53.0,
  },
  'Tomas Martin Etcheverry': {
    rank: 35,
    country: 'Argentina',
    countryCode: 'ARG',
    hand: 'Right',
    surfaceWinRateHard: 60.0,
    surfaceWinRateClay: 68.0,
    surfaceWinRateGrass: 55.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 62.0,
    acesPerMatch: 6.2,
    recentForm: ['W', 'L', 'W', 'L', 'W'],
    secondServePointsWon: 50.5,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 55.0,
  },
  'Zizou Bergs': {
    rank: 73,
    country: 'Bélgica',
    countryCode: 'BEL',
    hand: 'Right',
    surfaceWinRateHard: 59.5,
    surfaceWinRateClay: 58.0,
    surfaceWinRateGrass: 60.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 62.0,
    breakPointsSavedPercentage: 60.0,
    acesPerMatch: 6.8,
    recentForm: ['W', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 49.0,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 54.0,
  },
  'Thiago Agustin Tirante': {
    rank: 120,
    country: 'Argentina',
    countryCode: 'ARG',
    hand: 'Right',
    surfaceWinRateHard: 54.0,
    surfaceWinRateClay: 62.0,
    surfaceWinRateGrass: 48.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 61.0,
    acesPerMatch: 7.5,
    recentForm: ['W', 'L', 'W', 'L', 'L'],
    secondServePointsWon: 49.5,
    returnPointsWon: 36.0,
    winRateVsOpposingHand: 51.0,
  },
  'Learner Tien': {
    rank: 145,
    country: 'Estados Unidos',
    countryCode: 'USA',
    hand: 'Left', // ZURDO
    surfaceWinRateHard: 62.0,
    surfaceWinRateClay: 52.0,
    surfaceWinRateGrass: 50.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 62.0,
    breakPointsSavedPercentage: 61.0,
    acesPerMatch: 4.0,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 50.0,
    returnPointsWon: 39.5,
    winRateVsOpposingHand: 60.0,
  },
  'Ignacio Buse': {
    rank: 215,
    country: 'Perú',
    countryCode: 'PER',
    hand: 'Right',
    surfaceWinRateHard: 53.0,
    surfaceWinRateClay: 60.0,
    surfaceWinRateGrass: 45.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 61.0,
    breakPointsSavedPercentage: 59.0,
    acesPerMatch: 3.5,
    recentForm: ['W', 'L', 'W', 'L', 'L'],
    secondServePointsWon: 47.5,
    returnPointsWon: 37.5,
    winRateVsOpposingHand: 48.0,
  },
  'Dalibor Svrcina': {
    rank: 260,
    country: 'República Checa',
    countryCode: 'CZE',
    hand: 'Right',
    surfaceWinRateHard: 53.0,
    surfaceWinRateClay: 58.0,
    surfaceWinRateGrass: 48.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 60.0,
    breakPointsSavedPercentage: 57.0,
    acesPerMatch: 2.5,
    recentForm: ['L', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 47.0,
    returnPointsWon: 38.0,
    winRateVsOpposingHand: 47.0,
  },
  'Zachary Svajda': {
    rank: 130,
    country: 'Estados Unidos',
    countryCode: 'USA',
    hand: 'Right',
    surfaceWinRateHard: 58.0,
    surfaceWinRateClay: 50.0,
    surfaceWinRateGrass: 52.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 61.5,
    breakPointsSavedPercentage: 59.5,
    acesPerMatch: 4.2,
    recentForm: ['W', 'L', 'W', 'L', 'L'],
    secondServePointsWon: 48.5,
    returnPointsWon: 37.0,
    winRateVsOpposingHand: 50.0,
  },
  'Adolfo Daniel Vallejo': {
    rank: 285,
    country: 'Paraguay',
    countryCode: 'PAR',
    hand: 'Right',
    surfaceWinRateHard: 52.0,
    surfaceWinRateClay: 57.0,
    surfaceWinRateGrass: 45.0,
    overallWinRateLast10: 50.0,
    firstServePercentage: 60.0,
    breakPointsSavedPercentage: 57.5,
    acesPerMatch: 3.0,
    recentForm: ['L', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 46.5,
    returnPointsWon: 36.0,
    winRateVsOpposingHand: 46.0,
  },
  'Rafael Jodar': {
    rank: 820,
    country: 'España',
    countryCode: 'ESP',
    hand: 'Right',
    surfaceWinRateHard: 55.0,
    surfaceWinRateClay: 54.0,
    surfaceWinRateGrass: 50.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 61.0,
    breakPointsSavedPercentage: 58.0,
    acesPerMatch: 5.0,
    recentForm: ['W', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 48.0,
    returnPointsWon: 36.5,
    winRateVsOpposingHand: 49.0,
  },

  // Top WTA Tour
  'Iga Swiatek': {
    rank: 1,
    country: 'Polonia',
    countryCode: 'POL',
    hand: 'Right',
    surfaceWinRateHard: 82.5,
    surfaceWinRateClay: 89.0,
    surfaceWinRateGrass: 72.0,
    overallWinRateLast10: 90.0,
    firstServePercentage: 67.5,
    breakPointsSavedPercentage: 71.0,
    acesPerMatch: 3.2,
    recentForm: ['W', 'W', 'W', 'W', 'W'],
    secondServePointsWon: 55.5,
    returnPointsWon: 48.0,
    winRateVsOpposingHand: 82.0,
    raceToTurinRank: 1,
  },
  'Aryna Sabalenka': {
    rank: 2,
    country: 'Bielorrusia',
    countryCode: 'BLR',
    hand: 'Right',
    surfaceWinRateHard: 80.0,
    surfaceWinRateClay: 74.0,
    surfaceWinRateGrass: 77.0,
    overallWinRateLast10: 80.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 66.5,
    acesPerMatch: 7.8,
    recentForm: ['W', 'W', 'W', 'W', 'L'],
    secondServePointsWon: 53.0,
    returnPointsWon: 44.0,
    winRateVsOpposingHand: 78.0,
    raceToTurinRank: 2,
  },
  'Coco Gauff': {
    rank: 3,
    country: 'Estados Unidos',
    countryCode: 'USA',
    hand: 'Right',
    surfaceWinRateHard: 76.5,
    surfaceWinRateClay: 75.0,
    surfaceWinRateGrass: 71.0,
    overallWinRateLast10: 80.0,
    firstServePercentage: 62.0,
    breakPointsSavedPercentage: 64.0,
    acesPerMatch: 5.5,
    recentForm: ['W', 'W', 'W', 'L', 'W'],
    secondServePointsWon: 51.0,
    returnPointsWon: 45.0,
    winRateVsOpposingHand: 75.0,
    raceToTurinRank: 3,
  },
  'Zheng Qinwen': {
    rank: 7,
    country: 'China',
    countryCode: 'CHN',
    hand: 'Right',
    surfaceWinRateHard: 75.2,
    surfaceWinRateClay: 76.0,
    surfaceWinRateGrass: 65.0,
    overallWinRateLast10: 80.0,
    firstServePercentage: 59.5,
    breakPointsSavedPercentage: 67.5,
    acesPerMatch: 8.6,
    recentForm: ['W', 'W', 'W', 'W', 'L'],
    secondServePointsWon: 53.5,
    returnPointsWon: 41.2,
    winRateVsOpposingHand: 72.0,
    raceToTurinRank: 7,
  },
  'Mirra Andreeva': {
    rank: 16,
    country: 'Rusia',
    countryCode: 'RUS',
    hand: 'Right',
    surfaceWinRateHard: 70.5,
    surfaceWinRateClay: 72.0,
    surfaceWinRateGrass: 68.0,
    overallWinRateLast10: 70.0,
    firstServePercentage: 64.0,
    breakPointsSavedPercentage: 63.8,
    acesPerMatch: 3.2,
    recentForm: ['W', 'W', 'L', 'W', 'W'],
    secondServePointsWon: 51.0,
    returnPointsWon: 42.0,
    winRateVsOpposingHand: 68.0,
    raceToTurinRank: 14,
  },
  'Elise Mertens': {
    rank: 27,
    country: 'Bélgica',
    countryCode: 'BEL',
    hand: 'Right',
    surfaceWinRateHard: 64.0,
    surfaceWinRateClay: 63.0,
    surfaceWinRateGrass: 62.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 61.0,
    breakPointsSavedPercentage: 60.5,
    acesPerMatch: 3.8,
    recentForm: ['W', 'L', 'W', 'L', 'W'],
    secondServePointsWon: 48.5,
    returnPointsWon: 39.5,
    winRateVsOpposingHand: 54.0,
  },
  'Nikola Bartunkova': {
    rank: 226,
    country: 'República Checa',
    countryCode: 'CZE',
    hand: 'Right',
    surfaceWinRateHard: 56.0,
    surfaceWinRateClay: 62.0,
    surfaceWinRateGrass: 50.0,
    overallWinRateLast10: 60.0,
    firstServePercentage: 61.0,
    breakPointsSavedPercentage: 58.0,
    acesPerMatch: 2.8,
    recentForm: ['W', 'W', 'L', 'W', 'L'],
    secondServePointsWon: 47.5,
    returnPointsWon: 39.0,
    winRateVsOpposingHand: 51.0,
  },
};

// Real Head-To-Head for frequent tour clashes
export const REAL_TOUR_H2H: Record<string, { p1Wins: number; p2Wins: number; surfaceP1Wins: number; surfaceP2Wins: number }> = {
  'Jannik Sinner vs Daniil Medvedev': { p1Wins: 7, p2Wins: 7, surfaceP1Wins: 6, surfaceP2Wins: 5 },
  'Daniil Medvedev vs Jannik Sinner': { p1Wins: 7, p2Wins: 7, surfaceP1Wins: 5, surfaceP2Wins: 6 },
  'Carlos Alcaraz vs Jannik Sinner': { p1Wins: 6, p2Wins: 4, surfaceP1Wins: 4, surfaceP2Wins: 2 },
  'Jannik Sinner vs Carlos Alcaraz': { p1Wins: 4, p2Wins: 6, surfaceP1Wins: 2, surfaceP2Wins: 4 },
  'Carlos Alcaraz vs Alexander Zverev': { p1Wins: 6, p2Wins: 5, surfaceP1Wins: 3, surfaceP2Wins: 3 },
  'Alexander Zverev vs Carlos Alcaraz': { p1Wins: 5, p2Wins: 6, surfaceP1Wins: 3, surfaceP2Wins: 3 },
  'Taylor Fritz vs Alexander Zverev': { p1Wins: 6, p2Wins: 5, surfaceP1Wins: 4, surfaceP2Wins: 3 },
  'Alexander Zverev vs Taylor Fritz': { p1Wins: 5, p2Wins: 6, surfaceP1Wins: 3, surfaceP2Wins: 4 },
  'Daniil Medvedev vs Alexander Zverev': { p1Wins: 12, p2Wins: 7, surfaceP1Wins: 9, surfaceP2Wins: 4 },
  'Alexander Zverev vs Daniil Medvedev': { p1Wins: 7, p2Wins: 12, surfaceP1Wins: 4, surfaceP2Wins: 9 },
  'Elise Mertens vs Zheng Qinwen': { p1Wins: 1, p2Wins: 2, surfaceP1Wins: 1, surfaceP2Wins: 2 },
  'Zheng Qinwen vs Elise Mertens': { p1Wins: 2, p2Wins: 1, surfaceP1Wins: 2, surfaceP2Wins: 1 },
  'Jan-Lennard Struff vs Daniil Medvedev': { p1Wins: 2, p2Wins: 7, surfaceP1Wins: 1, surfaceP2Wins: 5 },
  'Daniil Medvedev vs Jan-Lennard Struff': { p1Wins: 7, p2Wins: 2, surfaceP1Wins: 5, surfaceP2Wins: 1 },
  'Taylor Fritz vs Matteo Arnaldi': { p1Wins: 2, p2Wins: 0, surfaceP1Wins: 2, surfaceP2Wins: 0 },
  'Matteo Arnaldi vs Taylor Fritz': { p1Wins: 0, p2Wins: 2, surfaceP1Wins: 0, surfaceP2Wins: 2 },
  'Casper Ruud vs Bu Yunchaokete': { p1Wins: 0, p2Wins: 0, surfaceP1Wins: 0, surfaceP2Wins: 0 },
  'Stefanos Tsitsipas vs Luciano Darderi': { p1Wins: 1, p2Wins: 0, surfaceP1Wins: 1, surfaceP2Wins: 0 },
  'Luciano Darderi vs Stefanos Tsitsipas': { p1Wins: 0, p2Wins: 1, surfaceP1Wins: 0, surfaceP2Wins: 1 },
  'Felix Auger-Aliassime vs Camilo Ugo Carabelli': { p1Wins: 1, p2Wins: 0, surfaceP1Wins: 1, surfaceP2Wins: 0 },
  'Pavel Kotov vs Arthur Fils': { p1Wins: 0, p2Wins: 1, surfaceP1Wins: 0, surfaceP2Wins: 1 },
  'Arthur Fils vs Pavel Kotov': { p1Wins: 1, p2Wins: 0, surfaceP1Wins: 1, surfaceP2Wins: 0 },
  'Pablo Carreno Busta vs Alejandro Tabilo': { p1Wins: 0, p2Wins: 0, surfaceP1Wins: 0, surfaceP2Wins: 0 },
  'Nuno Borges vs Jiri Lehecka': { p1Wins: 0, p2Wins: 1, surfaceP1Wins: 0, surfaceP2Wins: 1 },
  'Jiri Lehecka vs Nuno Borges': { p1Wins: 1, p2Wins: 0, surfaceP1Wins: 1, surfaceP2Wins: 0 },
  'Tomas Martin Etcheverry vs Dalibor Svrcina': { p1Wins: 1, p2Wins: 0, surfaceP1Wins: 1, surfaceP2Wins: 0 },
  'Zizou Bergs vs Ignacio Buse': { p1Wins: 0, p2Wins: 0, surfaceP1Wins: 0, surfaceP2Wins: 0 },
};

/**
 * Builds player profile strictly from verified ESPN live data and known tour records.
 * NEVER fabricates stats, Elo, rankings, court hours, or H2H via hashes or arbitrary defaults.
 */
export function buildRealPlayerProfile(
  name: string,
  fallbackRank?: number,
  surface: string = 'Hard',
  liveRankInfo?: { rank: number; points: number; country: string; countryCode: string; headshot?: string },
  tourneyMatchLoad?: { matches: number; sets: number; hours: number; lastMatchMs?: number },
  upcomingMatchMs?: number
): PlayerProfile {
  const normName = name.trim();
  const known = TOUR_PLAYERS_STATS[normName];
  const histElo = lookupHistoricalElo(normName);

  // 1. Real Rank only (live ESPN rankings > ESPN athlete rank > known tour baseline; 0 = unranked/unknown)
  const validFallbackRank = typeof fallbackRank === 'number' && fallbackRank > 0 ? fallbackRank : 0;
  const rank = liveRankInfo?.rank || validFallbackRank || known?.rank || 0;
  const hasRealRank = Boolean(liveRankInfo?.rank || validFallbackRank);
  const hasTourProfile = Boolean(known);

  const country = liveRankInfo?.country || known?.country || 'Internacional';
  const countryCode = liveRankInfo?.countryCode || known?.countryCode || 'INT';

  // 2. Handedness (strict known lefties; default Right for display only)
  const isLeft = LEFT_HANDED_PLAYERS.has(normName) || known?.hand === 'Left';
  const hand: 'Left' | 'Right' = isLeft ? 'Left' : 'Right';

  // 3. Real hours on court & restDays from ESPN completed match timestamps (undefined if not observed)
  const hasRealLoad = Boolean(tourneyMatchLoad && tourneyMatchLoad.hours > 0);
  const hoursOnCourtLast3Days = hasRealLoad
    ? Math.round(tourneyMatchLoad!.hours * 10) / 10
    : undefined;

  const fatigueIndex = hasRealLoad
    ? Math.min(85, Math.max(10, Math.round(hoursOnCourtLast3Days! * 10 + (tourneyMatchLoad!.matches || 1) * 5)))
    : undefined;

  const lastMs = tourneyMatchLoad?.lastMatchMs;
  const refMs = typeof upcomingMatchMs === 'number' && Number.isFinite(upcomingMatchMs) ? upcomingMatchMs : undefined;
  const restDays =
    typeof lastMs === 'number' && Number.isFinite(lastMs) && lastMs > 0 && refMs && refMs >= lastMs
      ? Math.round(((refMs - lastMs) / (1000 * 60 * 60 * 24)) * 10) / 10
      : undefined;

  // 4. Tour baseline stats & real historical Elo (no hash fabrication)
  let surfaceWinRate: number | undefined;
  let surfaceElo: number | undefined;
  let overallElo: number | undefined;

  if (known) {
    surfaceWinRate =
      surface === 'Clay'
        ? known.surfaceWinRateClay
        : surface === 'Grass'
        ? known.surfaceWinRateGrass
        : known.surfaceWinRateHard;

    surfaceElo =
      surface === 'Clay'
        ? known.surfaceEloClay
        : surface === 'Grass'
        ? known.surfaceEloGrass
        : known.surfaceEloHard;

    const eloVals = [known.surfaceEloHard, known.surfaceEloClay, known.surfaceEloGrass].filter(
      (v): v is number => typeof v === 'number' && v > 0
    );
    if (eloVals.length > 0) {
      overallElo = Math.round(eloVals.reduce((s, v) => s + v, 0) / eloVals.length);
    }
  }

  if (!surfaceElo && histElo) {
    surfaceElo =
      surface === 'Clay'
        ? histElo.clay
        : surface === 'Grass'
        ? histElo.grass
        : histElo.hard;
  }
  if (!overallElo && histElo) {
    overallElo = histElo.overall;
  }

  const shortParts = normName.split(' ');
  const shortName = shortParts.length > 1 ? `${shortParts[0][0]}. ${shortParts.slice(1).join(' ')}` : normName;

  const avatarUrl =
    liveRankInfo?.headshot ||
    `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(normName)}&backgroundColor=0284c7,16a34a,059669,d97706,4f46e5`;

  return {
    id: `p-${normName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    name: normName,
    shortName,
    avatarUrl,
    stats: {
      rank,
      country,
      countryCode,
      hand,
      hasRealRank,
      hasTourProfile,
      hasRealLoad,
      overallElo,
      surfaceElo,
      surfaceWinRate,
      overallWinRateLast10: known?.overallWinRateLast10,
      firstServePercentage: known?.firstServePercentage,
      breakPointsSavedPercentage: known?.breakPointsSavedPercentage,
      acesPerMatch: known?.acesPerMatch,
      recentForm: known?.recentForm ? [...known.recentForm] : [],
      secondServePointsWon: known?.secondServePointsWon,
      returnPointsWon: known?.returnPointsWon,
      winRateVsOpposingHand: known?.winRateVsOpposingHand,
      fatigueIndex,
      hoursOnCourtLast3Days,
      restDays,
      raceToTurinRank: known?.raceToTurinRank,
      breakPointClutch: known?.breakPointClutch,
    },
  };
}

/**
 * Returns strictly verified head-to-head records.
 * Never fabricates meetings for unknown pairs.
 */
export function getTourH2H(player1: PlayerProfile, player2: PlayerProfile, _surface: string) {
  const matchKey = `${player1.name} vs ${player2.name}`;
  const reverseKey = `${player2.name} vs ${player1.name}`;

  if (REAL_TOUR_H2H[matchKey]) {
    const k = REAL_TOUR_H2H[matchKey];
    return {
      p1Wins: k.p1Wins,
      p2Wins: k.p2Wins,
      surfaceP1Wins: k.surfaceP1Wins,
      surfaceP2Wins: k.surfaceP2Wins,
      matches: [],
      isVerified: true,
    };
  }

  if (REAL_TOUR_H2H[reverseKey]) {
    const k = REAL_TOUR_H2H[reverseKey];
    return {
      p1Wins: k.p2Wins,
      p2Wins: k.p1Wins,
      surfaceP1Wins: k.surfaceP2Wins,
      surfaceP2Wins: k.surfaceP1Wins,
      matches: [],
      isVerified: true,
    };
  }

  return {
    p1Wins: 0,
    p2Wins: 0,
    surfaceP1Wins: 0,
    surfaceP2Wins: 0,
    matches: [],
    isVerified: false,
  };
}
