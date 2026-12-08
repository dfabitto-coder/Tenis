import { ShadowBet } from '../types/tennis.js';

export function computeBetProfit(bet: ShadowBet, winnerId: string): number {
  if (winnerId === 'hit' || winnerId === 'won') {
    return bet.kellyUnits * (bet.odd - 1);
  }
  if (winnerId === 'miss' || winnerId === 'lost') {
    return -bet.kellyUnits;
  }
  if (winnerId === 'void' || !winnerId) {
    return 0;
  }

  const norm = (s: string) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

  const w = norm(winnerId);
  const p = norm(bet.playerName);
  const o = norm(bet.opponentName);
  if (p && (w === p || w.includes(p) || p.includes(w))) {
    return bet.kellyUnits * (bet.odd - 1);
  }
  if (o && (w === o || w.includes(o) || o.includes(w))) {
    return -bet.kellyUnits;
  }
  return 0;
}

export function mergeShadowBets(
  prev: ShadowBet[] = [],
  next: ShadowBet[] = []
): ShadowBet[] {
  const map = new Map<string, ShadowBet>();

  for (const bet of prev || []) {
    if (!bet || !bet.matchId) continue;
    map.set(bet.matchId, bet);
  }

  for (const bet of next || []) {
    if (!bet || !bet.matchId) continue;
    const existing = map.get(bet.matchId);
    if (!existing) {
      map.set(bet.matchId, bet);
      continue;
    }

    if (bet.status !== 'pending' && existing.status === 'pending') {
      map.set(bet.matchId, bet);
    } else if (bet.status === 'pending' && existing.status === 'pending') {
      map.set(bet.matchId, existing);
    } else if (bet.status === 'pending' && existing.status !== 'pending') {
      map.set(bet.matchId, existing);
    } else {
      map.set(bet.matchId, bet);
    }
  }

  return Array.from(map.values()).slice(-500);
}
