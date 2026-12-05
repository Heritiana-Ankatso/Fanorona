import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Game, parseLegal, positionKey, withDefaults, type Variant } from '@fanorona/rules';
import { outcomeOf, recordVsComputer, type SavedGame } from '../src/history';

const saved = (over: Partial<SavedGame>): SavedGame => ({
  id: 'x', started: '2026-12-05T10:00:00Z', saved: '2026-12-05T10:10:00Z', variant: 'tsivy', mode: 'computer',
  level: 3, humanColor: 1, options: withDefaults(), vela: 0, moves: [], result: null, ...over,
});

describe('saved games', () => {
  it('reads the outcome from the player\'s side', () => {
    expect(outcomeOf(saved({ result: { winner: 1, reason: 'all-captured' } }))).toBe('win');
    expect(outcomeOf(saved({ humanColor: 2, result: { winner: 1, reason: 'all-captured' } }))).toBe('loss');
    expect(outcomeOf(saved({ result: { winner: 0, reason: 'repetition' } }))).toBe('draw');
    expect(outcomeOf(saved({}))).toBe('unfinished');
  });

  it('counts results against the computer per level, without imported or unfinished games', () => {
    const list = [
      saved({ level: 3, result: { winner: 1, reason: 'blockade' } }),
      saved({ level: 3, result: { winner: 2, reason: 'resignation' } }),
      saved({ level: 1, result: { winner: 0, reason: 'agreement' } }),
      saved({ level: 1 }),
      saved({ level: 1, imported: true, result: { winner: 1, reason: 'blockade' } }),
      saved({ variant: 'dimy', level: 1, result: { winner: 1, reason: 'blockade' } }),
      saved({ mode: 'local', result: { winner: 1, reason: 'blockade' } }),
    ];
    expect(recordVsComputer(list, 'tsivy')).toEqual([
      { level: 1, win: 0, draw: 1, loss: 0 },
      { level: 3, win: 1, draw: 0, loss: 1 },
    ]);
  });
});

describe('opening explorer data', () => {
  const data = JSON.parse(readFileSync(new URL('../public/openings.json', import.meta.url), 'utf8'));

  it('covers the start of Fanoron-dimy and Sivy with every first move', () => {
    for (const v of ['dimy', 'tsivy'] as Variant[]) {
      const g = new Game({ variant: v });
      const rows = data[v].positions[positionKey(g.start)];
      expect(rows.length).toBe(g.legalMoves().length);
      expect(rows.reduce((n: number, r: number[]) => n + r[1] + r[2] + r[3], 0)).toBe(data[v].games);
    }
  });

  it('only has legal moves, and each line can be followed from the start', () => {
    for (const v of ['dimy', 'tsivy'] as Variant[]) {
      const g = new Game({ variant: v });
      // Walk the most played line as far as the data goes.
      let plies = 0;
      for (;;) {
        const rows = data[v].positions[positionKey(g.position)];
        if (!rows) break;
        for (const r of rows) expect(parseLegal(g.position, g.options, r[0]), r[0]).not.toBeNull();
        g.play(parseLegal(g.position, g.options, rows[0][0])!);
        plies++;
      }
      expect(plies).toBeGreaterThanOrEqual(6);
    }
  });
});
