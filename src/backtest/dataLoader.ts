/**
 * Backtesting Module - Data Loader
 * Ingests, caches, normalizes, and validates tennis-data.co.uk historical records.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as https from 'https';
import * as XLSX from 'xlsx';
import { NormalizedMatch, RawMatchRecord } from './types';

const HISTORICAL_DATA_DIR = path.resolve(process.cwd(), 'data', 'historical');

/**
 * Ensures cache directory exists
 */
export function ensureDataDirectory(): void {
  if (!fs.existsSync(HISTORICAL_DATA_DIR)) {
    fs.mkdirSync(HISTORICAL_DATA_DIR, { recursive: true });
  }
}

/**
 * Helper to download file via HTTPS buffer
 */
function downloadFileBuffer(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      // Handle redirects
      if (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307) {
        if (res.headers.location) {
          return resolve(downloadFileBuffer(res.headers.location));
        }
      }

      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode} when downloading ${url}`));
      }

      const chunks: Buffer[] = [];
      res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

/**
 * Convert Excel serial date or date string to JavaScript Date
 */
export function parseMatchDate(val: string | number | undefined): Date {
  if (!val) return new Date('2000-01-01');

  // Excel serial number (e.g. 44927 is 2023-01-02)
  if (typeof val === 'number' || (!isNaN(Number(val)) && !String(val).includes('-') && !String(val).includes('/'))) {
    const num = Number(val);
    if (num > 20000 && num < 60000) {
      // Excel epoch starts at 1899-12-30 (accounting for 1900 leap year bug)
      const date = new Date(Math.round((num - 25569) * 86400 * 1000));
      if (!isNaN(date.getTime())) return date;
    }
  }

  const str = String(val).trim();
  // Format: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  }

  // Format: DD/MM/YYYY or D/M/YYYY
  const slashParts = str.split('/');
  if (slashParts.length === 3) {
    const p0 = parseInt(slashParts[0], 10);
    const p1 = parseInt(slashParts[1], 10);
    const p2 = parseInt(slashParts[2], 10);
    const year = p2 < 100 ? 2000 + p2 : p2;
    // Assuming DD/MM/YYYY
    const d = new Date(year, p1 - 1, p0);
    if (!isNaN(d.getTime())) return d;
  }

  const fallback = new Date(str);
  return isNaN(fallback.getTime()) ? new Date('2000-01-01') : fallback;
}

/**
 * Normalizes player name for consistent matching
 * e.g., "Nadal R. " -> "Nadal R."
 */
export function normalizePlayerName(name: string | undefined): string {
  if (!name) return 'Unknown';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '.') // Ensure single trailing dot
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // strip diacritics
}

/**
 * Safely parse odds to number
 */
function parseOdd(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
  return !isNaN(num) && num > 1.01 && num < 100 ? Math.round(num * 100) / 100 : null;
}

/**
 * Normalizes raw match record
 */
export function normalizeMatch(raw: RawMatchRecord, index: number, sourceYear: number): NormalizedMatch | null {
  const winner = normalizePlayerName(raw.Winner);
  const loser = normalizePlayerName(raw.Loser);

  if (!winner || !loser || winner === 'Unknown' || loser === 'Unknown') {
    return null;
  }

  const date = parseMatchDate(raw.Date);
  const year = date.getFullYear() > 1990 ? date.getFullYear() : sourceYear;
  const dateStr = date.toISOString().split('T')[0];

  const rawSurf = (raw.Surface || '').toLowerCase();
  let surface: 'Hard' | 'Clay' | 'Grass' | 'Carpet' = 'Hard';
  if (rawSurf.includes('clay')) surface = 'Clay';
  else if (rawSurf.includes('grass')) surface = 'Grass';
  else if (rawSurf.includes('carpet')) surface = 'Carpet';

  const comment = (raw.Comment || 'Completed').trim();
  const isRetired =
    comment.toLowerCase().includes('ret') ||
    comment.toLowerCase().includes('w/o') ||
    comment.toLowerCase().includes('walkover') ||
    comment.toLowerCase().includes('disq');

  const psw = parseOdd(raw.PSW);
  const psl = parseOdd(raw.PSL);
  const b365w = parseOdd(raw.B365W);
  const b365l = parseOdd(raw.B365L);
  const maxw = parseOdd(raw.MaxW);
  const maxl = parseOdd(raw.MaxL);
  const avgw = parseOdd(raw.AvgW);
  const avgl = parseOdd(raw.AvgL);

  const wRank = parseInt(String(raw.WRank || '100'), 10) || 100;
  const lRank = parseInt(String(raw.LRank || '100'), 10) || 100;

  // Strict anti-leakage: decouple Player 1 and Player 2 from match outcome
  // Alphabetical comparison ensures completely unbiased 50/50 prior distribution
  const isP1Winner = winner.localeCompare(loser) < 0;
  const player1 = isP1Winner ? winner : loser;
  const player2 = isP1Winner ? loser : winner;
  const p1Rank = isP1Winner ? wRank : lRank;
  const p2Rank = isP1Winner ? lRank : wRank;

  return {
    id: `td-${year}-${index}-${player1.substring(0, 4)}-${player2.substring(0, 4)}`,
    date,
    dateStr,
    year,
    tournament: raw.Tournament || raw.Location || 'ATP Tour',
    surface,
    round: raw.Round || 'Main Draw',
    player1,
    player2,
    winner,
    loser,
    p1Rank,
    p2Rank,
    comment,
    isRetired,
    odds: {
      pinnacle: psw && psl ? { p1: isP1Winner ? psw : psl, p2: isP1Winner ? psl : psw } : null,
      bet365: b365w && b365l ? { p1: isP1Winner ? b365w : b365l, p2: isP1Winner ? b365l : b365w } : null,
      best: maxw && maxl ? { p1: isP1Winner ? maxw : maxl, p2: isP1Winner ? maxl : maxw } : null,
      avg: avgw && avgl ? { p1: isP1Winner ? avgw : avgl, p2: isP1Winner ? avgl : avgw } : null,
    },
  };
}

/**
 * Loads or downloads ATP dataset for a specific year
 */
export async function loadYearData(year: number, circuit: 'ATP' | 'WTA' = 'ATP'): Promise<NormalizedMatch[]> {
  ensureDataDirectory();
  const cachedFile = path.join(HISTORICAL_DATA_DIR, `${circuit.toLowerCase()}_${year}.json`);

  if (fs.existsSync(cachedFile)) {
    try {
      const raw = fs.readFileSync(cachedFile, 'utf-8');
      const parsed: NormalizedMatch[] = JSON.parse(raw);
      // Re-hydrate dates
      return parsed.map((m) => ({ ...m, date: new Date(m.date) }));
    } catch (e) {
      console.warn(`Cache corrupted for ${year}, re-downloading...`);
    }
  }

  console.log(`[DataLoader] Fetching ${circuit} historical data for ${year}...`);

  let rawRecords: RawMatchRecord[] = [];

  // Source strategy:
  // 1. For 2020-2024: Verified tennis-data.co.uk mirror files on GitHub
  if (year >= 2020 && year <= 2025 && circuit === 'ATP') {
    const url = `https://raw.githubusercontent.com/gmalbert/tennis-predictions/main/data_files/${year}.xlsx`;
    try {
      const buf = await downloadFileBuffer(url);
      const wb = XLSX.read(buf, { type: 'buffer' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      rawRecords = XLSX.utils.sheet_to_json<RawMatchRecord>(sheet);
    } catch (err: any) {
      console.warn(`Could not fetch ${url}: ${err.message}`);
    }
  }

  // 2. For 2000-2019: Ingest from compiled tennis-data.co.uk dataset
  if (rawRecords.length === 0) {
    const csvUrl =
      circuit === 'WTA'
        ? 'https://raw.githubusercontent.com/0xsimulacra/MLT/master/df_wta.csv'
        : 'https://raw.githubusercontent.com/0xsimulacra/MLT/master/df_atp.csv';

    const localMasterCsv = path.join(HISTORICAL_DATA_DIR, circuit === 'WTA' ? 'df_wta.csv' : 'df_atp.csv');

    if (!fs.existsSync(localMasterCsv)) {
      console.log(`[DataLoader] Downloading master dataset from tennis-data archive...`);
      const buf = await downloadFileBuffer(csvUrl);
      fs.writeFileSync(localMasterCsv, buf);
    }

    const csvContent = fs.readFileSync(localMasterCsv, 'utf-8');
    const wb = XLSX.read(csvContent, { type: 'string' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const allRecords = XLSX.utils.sheet_to_json<RawMatchRecord>(sheet);

    // Filter by requested year
    rawRecords = allRecords.filter((r) => {
      const d = parseMatchDate(r.Date);
      return d.getFullYear() === year;
    });
  }

  const normalized = rawRecords
    .map((r, i) => normalizeMatch(r, i, year))
    .filter((m): m is NormalizedMatch => m !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  // Cache to disk
  try {
    fs.writeFileSync(cachedFile, JSON.stringify(normalized, null, 2));
    console.log(`[DataLoader] Saved ${normalized.length} matches for ${year} to cache.`);
  } catch (e) {
    console.error(`Failed to cache ${year}:`, e);
  }

  return normalized;
}

/**
 * Loads a continuous sequence of years in chronological order
 */
export async function loadHistoricalDataset(
  startYear: number,
  endYear: number,
  circuit: 'ATP' | 'WTA' | 'both' = 'ATP'
): Promise<NormalizedMatch[]> {
  const allMatches: NormalizedMatch[] = [];

  const circuits: ('ATP' | 'WTA')[] = circuit === 'both' ? ['ATP', 'WTA'] : [circuit];

  for (const circ of circuits) {
    for (let yr = startYear; yr <= endYear; yr++) {
      try {
        const yearMatches = await loadYearData(yr, circ);
        allMatches.push(...yearMatches);
      } catch (err: any) {
        console.error(`[DataLoader] Error loading ${circ} for ${yr}: ${err.message}`);
      }
    }
  }

  // Sort strictly chronologically
  return allMatches.sort((a, b) => a.date.getTime() - b.date.getTime());
}
