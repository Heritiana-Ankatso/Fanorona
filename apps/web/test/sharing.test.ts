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
