import { describe, expect, it } from 'vitest';
import { Game, legalMoves, loadRecord, splitRecords, withDefaults } from '@fanorona/rules';
import {
  anonymousRecord, archiveGame, clearGames, exportGames, HISTORY_KEY, importGames, listGames, newGameId, type ArchivedGame,
} from '../src/history';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  limit = Infinity;
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new Error('QuotaExceededError');
    this.m.set(k, v);
  }
}

/** A short finished game: play first legal moves until the game ends. */
function playedGame(variant: 'telo' | 'dimy'): Game {
  const g = new Game({ variant, options: withDefaults() });
  while (!g.result && g.history.length < 400) g.play(legalMoves(g.position, g.options)[0]);
  if (!g.result) g.finish({ winner: 0, reason: 'agreement' });
  return g;
}

function entry(g: Game, extra: Partial<ArchivedGame> = {}): ArchivedGame {
  const r = g.result!;
  return {
    id: newGameId(),
    ended: '2026-12-05T10:00:00.000Z',
    variant: g.start.variant,
    mode: 'computer',
    level: 3,
    human: 1,
    result: r.winner === 0 ? '1/2-1/2' : r.winner === 1 ? '1-0' : '0-1',
    reason: r.reason,
    plies: g.history.length,
    record: g.toRecord({ Date: '2026.12.05', White: 'Rakoto', Black: 'Computer level 3', Termination: r.reason }),
    ...extra,
  };
}

describe('game history', () => {
  it('keeps one entry per game id, newest last', () => {
    const s = new MemStorage();
    const e = entry(playedGame('dimy'));
    archiveGame(e, s);
    archiveGame({ ...e, plies: 1 }, s);
    archiveGame(entry(playedGame('telo')), s);
    const list = listGames(s);
    expect(list.length).toBe(2);
    expect(list[0].plies).toBe(1);
    clearGames(s);
    expect(listGames(s)).toEqual([]);
  });

  it('drops the oldest games when storage is full', () => {
    const s = new MemStorage();
    const e = entry(playedGame('dimy'));
    s.limit = JSON.stringify(Array(20).fill(e)).length;
    for (let i = 0; i < 30; i++) archiveGame({ ...e, id: String(i) }, s);
    const ids = listGames(s).map((g) => g.id);
    expect(ids.length).toBeLessThanOrEqual(20);
    expect(ids[ids.length - 1]).toBe('29');
  });

  it('exports all games to one file that splits and imports back', () => {
    const s = new MemStorage();
    const games = [entry(playedGame('dimy')), entry(playedGame('telo'))];
    const text = exportGames(games);
    const parts = splitRecords(text);
    expect(parts.length).toBe(2);
    expect(loadRecord(parts[0]).game.history.length).toBe(games[0].plies);
    expect(importGames(text, {}, s)).toEqual({ added: 2, failed: 0, skipped: 0 });
    expect(importGames(text, {}, s)).toEqual({ added: 0, failed: 0, skipped: 2 });
    expect(importGames('[Variant "dimy"]\n\n1. a1 9 *\n', {}, s).failed).toBe(1);
    const back = listGames(s);
    expect(back.map((g) => g.mode)).toEqual(['import', 'import']);
    expect(back[0].ended.slice(0, 10)).toBe('2026-12-05');
    expect(s.getItem(HISTORY_KEY)).toContain('Rakoto');
  });

  it('shares games without names, date or comments, and they still replay', () => {
    const g = playedGame('dimy');
    const e = entry(g, { record: entry(g).record.replace('1. ', '{played at home} 1. ') });
    const anon = anonymousRecord(e);
    expect(anon).not.toContain('Rakoto');
    expect(anon).not.toContain('2026.12.05');
    expect(anon).not.toContain('home');
    expect(anon).toContain('[White "Human"]');
    expect(anon).toContain('[Black "Computer level 3"]');
    expect(anon).toContain('[Month "2026-12"]');
    const re = loadRecord(anon);
    expect(re.game.history.map((h) => h.stored)).toEqual(g.history.map((h) => h.stored));
  });
});
