import { describe, expect, it } from 'vitest';
import { Game, legalMoves, loadRecord, splitRecords, withDefaults } from '@fanorona/rules';
import { anonymousTags, type SavedGame } from '../src/history';

function played(): Game {
  const g = new Game({ variant: 'dimy', options: withDefaults() });
  for (let i = 0; i < 8 && !g.result; i++) g.play(legalMoves(g.position, g.options)[0]);
  g.finish({ winner: 2, reason: 'resignation' });
  return g;
}

describe('anonymous game records', () => {
  it('names only the opponent type and the month, and still replays', () => {
    const game = played();
    const saved: SavedGame = {
      id: 'x', started: '2026-12-05T09:30:00.000Z', saved: '2026-12-05T09:40:00.000Z', variant: 'dimy', mode: 'computer',
      level: 3, humanColor: 1, options: withDefaults(), vela: 0, names: { 1: 'Rakoto' },
      moves: game.history.map((h) => h.stored), result: game.result, ended: game.result,
    };
    const rec = game.toRecord(anonymousTags(saved));
    expect(rec).not.toContain('Rakoto');
    expect(rec).not.toContain('2026.12.05');
    expect(rec).toContain('[White "Human"]');
    expect(rec).toContain('[Black "Computer level 3"]');
    expect(rec).toContain('[Month "2026-12"]');
    expect(rec).toContain('[Termination "resignation"]');
    expect(loadRecord(rec).game.history.map((h) => h.stored)).toEqual(saved.moves);
    expect(anonymousTags({ ...saved, mode: 'local' })).toMatchObject({ White: 'Human', Black: 'Human' });
  });

  it('splits a file of several games', () => {
    const a = played().toRecord({ White: 'A' });
    const b = played().toRecord({ White: 'B' });
    const parts = splitRecords(a + '\n' + b);
    expect(parts.length).toBe(2);
    expect(parts[1]).toContain('[White "B"]');
    expect(splitRecords('\n\n')).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { flushShared, setShareChoice, shareBody, shareGame, shareState, shouldAskToShare } from '../src/share';

class Mem implements Storage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
const URL_ = 'https://script.google.com/macros/s/x/exec';

describe('opt-in sharing', () => {
  it('is not offered without a receiver, and asks once after three games', () => {
    const s = new Mem();
    expect(shouldAskToShare(5, s, '')).toBe(false);
    expect(shouldAskToShare(2, s, URL_)).toBe(false);
    expect(shouldAskToShare(3, s, URL_)).toBe(true);
    setShareChoice('no', s);
    expect(shouldAskToShare(9, s, URL_)).toBe(false);
  });

  it('sends nothing until the player agrees, then each game once, and keeps games when offline', async () => {
    const s = new Mem();
    const calls: string[] = [];
    let online = true;
    const post = (async (_u: string, init: RequestInit) => {
      if (!online) throw new TypeError('offline');
      calls.push(String(init.body));
      return new Response();
    }) as typeof fetch;
    const body = shareBody(played().toRecord(), withDefaults({ repetitionDraw: 5 } as never));
    await shareGame('a', body, s, URL_, post);
    expect(calls.length).toBe(0);
    setShareChoice('yes', s);
    await shareGame('a', body, s, URL_, post);
    await shareGame('a', body, s, URL_, post);
    expect(calls.length).toBe(1);
    expect(JSON.parse(calls[0]).v).toBe(1);
    online = false;
    await shareGame('b', body, s, URL_, post);
    expect(shareState(s).pending.map((p) => p.id)).toEqual(['b']);
    online = true;
    await flushShared(s, URL_, post);
    expect(shareState(s).pending).toEqual([]);
    expect(calls.length).toBe(2);
  });

  it('the receiver accepts an anonymous record and refuses names or other tags', () => {
    const ctx: Record<string, unknown> = {};
    runInNewContext(readFileSync(new URL('../../../backend/share-receiver/Code.gs', import.meta.url), 'utf8'), ctx);
    const parse = ctx.parseRecord as (t: string) => { plies: number } | null;
    const game = played();
    const tags = { White: 'Human', Black: 'Computer level 3', Month: '2026-12', Termination: 'resignation' };
    expect(parse(game.toRecord(tags))?.plies).toBe(game.history.length);
    expect(parse(game.toRecord({ ...tags, White: 'Rakoto' }))).toBeNull();
    expect(parse(game.toRecord({ ...tags, Date: '2026.12.05' }))).toBeNull();
    expect(parse(game.toRecord(tags).replace('1. ', '{hello} 1. '))).toBeNull();
  });
});
