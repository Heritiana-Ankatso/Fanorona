import { describe, expect, it } from 'vitest';
import { Game, legalMoves, loadRecord, parseFen, parseRecord, RecordError, toFen, withDefaults } from '../src/index.js';

import { TELO_GAME } from './fixtures.js';

describe('game records', () => {
  it('reads tags written on one line and direction notation', () => {
    const r = parseRecord(TELO_GAME);
    expect(r.tags).toEqual({ Variant: 'telo', Vela: 'no' });
    expect(r.moves.length).toBe(33);
    expect(r.moves[6]).toBe('c3 2');
    expect(r.result).toBe('1-0');
  });

  it('replays the telo game to three in a row and writes it back unchanged', () => {
    const { game, variant } = loadRecord(TELO_GAME);
    expect(variant).toBe('telo');
    expect(game.result).toEqual({ winner: 1, reason: 'three-in-a-row' });
    expect(game.history[29].pointPath).toBe('c3-b3');
    const again = loadRecord(game.toRecord());
    expect(again.game.history.map((h) => h.stored)).toEqual(game.history.map((h) => h.stored));
    expect(game.toRecord()).toContain('15. b3 4 c3 4 16. c2 8 b2 2 17. a3 3 1-0');
  });

  it('accepts point paths, comments, variations, NAGs and marks', () => {
    const text = `[Variant "telo"]\n1. @b1 {centre is free} @a2 2. @b3 @b2 ; comment\n3. @c3 (3. @a1 @c1) @c1 4. c3-c2?! b2-a3 $2 *`;
    const { game } = loadRecord(text);
    expect(game.history.map((h) => h.stored)).toEqual(['@b1', '@a2', '@b3', '@b2', '@c3', '@c1', 'c3 2', 'b2 7']);
    expect(game.result).toBeNull();
  });

  it('round-trips a Sivy game in either notation and guesses the board without a tag', () => {
    const g = new Game({ variant: 'tsivy' });
    for (let i = 0; i < 12 && !g.result; i++) g.play(g.legalMoves()[(i * 7) % g.legalMoves().length]);
    const stored = loadRecord(g.toRecord());
    expect(stored.variant).toBe('tsivy');
    expect(toFen(stored.game.position)).toBe(toFen(g.position));
    const paths = g.history.map((h) => h.pointPath).join(' ');
    const byPath = loadRecord(paths);
    expect(byPath.variant).toBe('tsivy');
    expect(toFen(byPath.game.position)).toBe(toFen(g.position));
  });

  it('reads dimy, FEN start positions and vela games', () => {
    const g = new Game({ variant: 'dimy' });
    g.play(g.legalMoves()[0]);
    g.play(g.legalMoves()[0]);
    const fen = toFen(g.position);
    const r = loadRecord(`[Variant "dimy"]\n[FEN "${fen}"]\n*`);
    expect(toFen(r.game.position)).toBe(fen);
    const v = loadRecord(`[Variant "sivy"]\n[Vela "yes"]\n*`);
    expect(v.game.start.vela).toBe(2);
    expect(legalMoves(parseFen(toFen(v.game.start)), withDefaults()).length).toBeGreaterThan(0);
  });

  it('ends the game with the written result when the rules do not', () => {
    const r = loadRecord('[Variant "telo"] 1. @b1 @a2 0-1');
    expect(r.game.result).toEqual({ winner: 2, reason: 'resignation' });
    expect(loadRecord('[Variant "telo"] 1. @b1 @a2 1/2-1/2').game.result?.reason).toBe('agreement');
  });

  it('names the move that fails', () => {
    expect(() => loadRecord('[Variant "telo"] 1. @b1 @b1')).toThrow(/1\.\.\. @b1 is not a legal move/);
    expect(() => loadRecord('[Variant "telo"] 1. @b1 xyz')).toThrow(RecordError);
  });
});

describe('telo back-row start', () => {
  it('reads [Setup "rows"] and writes it back', () => {
    const g = new Game({ variant: 'telo', options: { teloStart: 'rows' } });
    g.play(g.legalMoves()[0]);
    g.play(g.legalMoves()[0]);
    const text = g.toRecord();
    expect(text).toContain('[Setup "rows"]');
    const r = loadRecord(text);
    expect(r.game.options.teloStart).toBe('rows');
    expect(toFen(r.game.position)).toBe(toFen(g.position));
    expect(loadRecord('[Variant "telo"] 1. @b1 *').game.options.teloStart).toBe('empty');
  });
});
