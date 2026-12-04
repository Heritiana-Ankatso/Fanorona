import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, parseLegal, toFen } from '@fanorona/rules';
import { chooseMove } from '../src/ai';

function selfPlay(variant: 'telo' | 'dimy' | 'tsivy', white: number, black: number, maxPlies: number) {
  const g = new Game({ variant });
  while (!g.result && g.history.length < maxPlies) {
    const level = g.position.turn === 1 ? white : black;
    const r = chooseMove(toFen(g.position), g.options, level);
    expect(r).not.toBeNull();
    const m = parseLegal(g.position, g.options, r!.move);
    expect(m).not.toBeNull();
    g.play(m!);
  }
  return g;
}

describe('placeholder computer player', () => {
  // The player picks randomly among good moves (and blunders on purpose at low levels).
  // Seed the randomness so a single unlucky game cannot fail the suite.
  beforeEach(() => {
    let seed = 12345;
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  });
  afterEach(() => vi.restoreAllMocks());

  it('plays legal moves in every game', () => {
    for (const v of ['telo', 'dimy', 'tsivy'] as const) selfPlay(v, 2, 1, 30);
  });
  it('a stronger level beats the beginner level at dimy', () => {
    const g = selfPlay('dimy', 3, 1, 200);
    expect(g.result?.winner).toBe(1);
  }, 60000);
});
