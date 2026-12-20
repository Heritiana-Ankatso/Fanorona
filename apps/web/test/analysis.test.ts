import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Game, loadRecord, toFen } from '@fanorona/rules';
import { analyse, judge, negate, parseExact, parseLength, proofScore, scoreSentence, scoreText, whiteBar, type PositionEval, type Score } from '../src/analysis';
// @ts-expect-error plain JS module without types
import { FanoronaEngine } from '../../../engine/wasm/fanorona-engine.js';
import { TELO_GAME } from '../../../packages/rules/test/fixtures';

async function engine() {
  const e = await FanoronaEngine.load(await readFile(new URL('../../../engine/wasm/fanorona_engine.wasm', import.meta.url)));
  e.command('fep');
  return e as { command(s: string): string };
}

function run(e: { command(s: string): string }, game: Game, movetimeMs = 50) {
  const moves = game.history.map((h) => h.stored);
  const turns = [game.start.turn, ...game.history.map((h) => h.after.turn)] as (1 | 2)[];
  const evals: PositionEval[] = [];
  const exact = game.start.variant === 'telo';
  analyse((l) => e.command(l), { startFen: toFen(game.start), moves, options: { ...game.options }, movetimeMs }, (p) => evals.push(p), exact);
  return { evals, turns, verdicts: judge(evals, moves, turns, exact) };
}

describe('game analysis', () => {
  it('finds the losing move 15...c3-b3 in the telo game, exactly', async () => {
    const { game } = loadRecord(TELO_GAME);
    const { evals, turns, verdicts } = run(await engine(), game);
    expect(evals.length).toBe(34);
    expect(evals[33].over).toBe(1);
    expect(game.history[29].pointPath).toBe('c3-b3');
    expect(verdicts[29]?.judgement).toBe('blunder');
    expect(scoreText(evals[29].score, turns[29], true)).toBe('=');
    // After it White wins by force: 16. c2-c3 is shown as a win in 2 moves.
    expect(scoreText(evals[30].score, turns[30], true)).toBe('#2');
    // The moves after it are all best.
    expect(verdicts.slice(30).every((v) => v?.judgement === 'best' || v?.judgement === 'only')).toBe(true);
  }, 30000);

  it('scores a short Sivy game and labels each move', async () => {
    const g = new Game({ variant: 'tsivy' });
    for (let i = 0; i < 6; i++) g.play(g.legalMoves()[g.legalMoves().length - 1]);
    const { evals, verdicts } = run(await engine(), g, 40);
    expect(evals.length).toBe(7);
    expect(evals.every((e) => e.best || e.over !== undefined)).toBe(true);
    expect(verdicts.every((v) => v !== null)).toBe(true);
  }, 30000);
});

describe('proven results (proof search)', () => {
  it('parses the engine reply to "exact"', async () => {
    const { parseExact, provenLosing, pvOfReply } = await import('../src/analysis');
    const p = parseExact('move b2 9A\tpath b2-c3A\tvalue draw\nmove c2 8A\tpath c2-c3A\tvalue loss\nmove d2 7A\tpath d2-c3A\tvalue unknown\nexact unknown\n');
    expect(p).toEqual({ value: null, moves: { 'b2 9A': 'draw', 'c2 8A': 'loss' } });
    expect(provenLosing(p!)).toEqual(['c2 8A']);
    expect(provenLosing({ value: 'loss', moves: { 'c2 8A': 'loss' } })).toEqual([]);
    expect(pvOfReply('info depth 3 score cp 10 nodes 5 time 1 pv b2 9A c4 1W d2 7A\nbestmove b2 9A\n')).toEqual(['b2 9A', 'c4 1W', 'd2 7A']);
    expect(pvOfReply('info depth 1 score cp 0 nodes 5 time 1 pv @b2 @a1\n')).toEqual(['@b2', '@a1']);
  });

  // Needs the shipped 7-stone tables (npm run tables -w apps/web); skipped without them.
  const tables = new URL('../public/tables/dimy-7.ftb.gz', import.meta.url);
  it.skipIf(!existsSync(tables))('proves the dimy first moves that lose, and calls such a move a losing move', async () => {
    const e = await engine();
    (e as unknown as { loadTables(b: Uint8Array): number }).loadTables(gunzipSync(readFileSync(tables)));
    const g = new Game({ variant: 'dimy' });
    g.play(g.legalMoves().find((m) => require_path(g, m) === 'c2-c3A')!);
    const moves = g.history.map((h) => h.stored);
    const turns = [g.start.turn, ...g.history.map((h) => h.after.turn)] as (1 | 2)[];
    const evals: PositionEval[] = [];
    analyse((l) => e.command(l), { startFen: toFen(g.start), moves, options: { ...g.options }, movetimeMs: 50, exactMs: 20000, fromPly: 0 }, (p) => evals.push(p), false);
    const proof = evals[0].proof!;
    expect(proof.moves['b2 9A']).toBe('draw');
    expect(proof.moves['c2 8A']).toBe('loss');
    const v = judge(evals, moves, turns, false);
    expect(v[0]?.proven).toBe('loss');
    expect(v[0]?.judgement).toBe('blunder');
  }, 120000);
});

describe('exact Fanoron-dimy bar (proof only)', () => {
  it('reads the distance of a proof and turns a proof into a score', () => {
    expect(parseExact('move b1 8A\tpath b1-b2A\tvalue win\ndistance 13\nexact win\n')).toEqual({ value: 'win', moves: { 'b1 8A': 'win' }, distance: 13 });
    expect(parseExact('exact draw\n')?.distance).toBeUndefined();
    expect(proofScore(null, 5)).toBeNull();
    expect(proofScore('draw', 5)).toEqual({ kind: 'cp', n: 0 });
    expect(proofScore('win', 9)).toEqual({ kind: 'win', n: 9 });
    expect(proofScore('loss', 4)).toEqual({ kind: 'loss', n: 4 });
    // 7 stones and more: win/draw/loss only, so no distance, and never a stone count.
    expect(proofScore('win')).toEqual({ kind: 'win', n: 1, far: true });
  });

  it('reads the reply to "length"', () => {
    expect(parseLength('length 21\n')).toBe(21);
    expect(parseLength('length unknown\n')).toBeNull();
    expect(parseLength('error length needs dimy\n')).toBeNull();
  });

  it('shows White wins / Draw / Black wins, with moves only when known', () => {
    const far: Score = { kind: 'win', n: 1, far: true };
    expect(scoreText(far, 1, true)).toBe('1–0');
    expect(scoreText(far, 2, true)).toBe('0–1');
    expect(negate(far)).toEqual({ kind: 'loss', n: 1, far: true });
    expect(whiteBar(far, 1)).toBe(1);
    expect(whiteBar(far, 2)).toBe(-1);
    expect(scoreText({ kind: 'cp', n: 0 }, 1, true)).toBe('=');
    expect(scoreText({ kind: 'win', n: 5 }, 1, true)).toBe('#3');
    expect(scoreText({ kind: 'win', n: 3 }, 2, true)).toBe('−#2');
    expect(scoreSentence(far, 1, true)).toBe('White wins with best play.');
    expect(scoreSentence({ kind: 'cp', n: 0 }, 1, true)).toBe('Draw with best play.');
    expect(scoreSentence(null, 1, true)).toBe('');
  });

  const tables = new URL('../public/tables/dimy-7.ftb.gz', import.meta.url);
  async function proofEngine() {
    const e = await engine();
    (e as unknown as { loadTables(b: Uint8Array): number }).loadTables(gunzipSync(readFileSync(tables)));
    return e;
  }
  const analyseAll = (e: { command(s: string): string }, g: Game, extra: object = {}) => {
    const moves = g.history.map((h) => h.stored);
    const evals: PositionEval[] = [];
    analyse((l) => e.command(l), { startFen: toFen(g.start), moves, options: { ...g.options }, movetimeMs: 30, exactMs: 700, exactFirstMs: 6000, proofOnly: true, proofCapMs: 20000, ...extra }, (p) => (evals[p.ply] = p), false);
    return evals;
  };

  it.skipIf(!existsSync(tables))('proves every position of a game: draw, then Black wins after a losing first move; never a stone score', async () => {
    const e = await proofEngine();
    const g = new Game({ variant: 'dimy' });
    g.play(g.legalMoves().find((m) => require_path(g, m) === 'c2-c3A')!);
    g.play(g.legalMoves()[0]);
    const evals = analyseAll(e, g);
    expect(evals.length).toBe(3);
    expect(evals[0].score).toEqual({ kind: 'cp', n: 0 }); // the dimy start is a draw...
    expect(evals[0].proof?.value).toBe('draw');
    expect(evals[0].proof?.moves['c2 8A']).toBe('loss'); // ...but c2-c3A loses
    // After it White is lost: shown from Black's side as a win, in 21 plies (11 moves) found by search above the tables.
    expect(evals[1].score).toEqual({ kind: 'win', n: 21 });
    expect(scoreText(evals[1].score, 2, true)).toBe('−#11');
    for (const ev of evals) expect(ev.score === null || ev.score.kind !== 'cp' || ev.score.n === 0).toBe(true);
    // The best move of a drawn position keeps the draw.
    expect(evals[0].proof?.moves[evals[0].best!]).toBe('draw');
  }, 120000);

  it.skipIf(!existsSync(tables))('shows an exact move count in a position of up to 6 stones, and unknown (no score) when the proof is cut off', async () => {
    const e = await proofEngine();
    // Three White stones against one Black stone: White wins, and 4 stones are in the tables with distances.
    const fen = '5/5/1B3/5/WW1W1 w 0 1 -';
    const evals: PositionEval[] = [];
    analyse((l) => e.command(l), { startFen: fen, moves: [], options: {}, movetimeMs: 30, exactMs: 500, proofOnly: true }, (p) => (evals[p.ply] = p), false);
    const s = evals[0].score;
    expect(s?.kind).toBe('win');
    expect((s as { far?: true }).far).toBeUndefined();
    expect(scoreText(s, 1, true)).toMatch(/^#\d+$/);
    // The same position at 6 stones' limit: the distance is the table's, e.g. win in 13 plies for 5 stones.
    const five: PositionEval[] = [];
    analyse((l) => e.command(l), { startFen: 'BB3/5/5/2W2/WWW2 w 0 1 -', moves: [], options: {}, movetimeMs: 30, exactMs: 500, proofOnly: true }, (p) => (five[p.ply] = p), false);
    expect(five[0].proof?.distance).toBe(13);
    expect(scoreText(five[0].score, 1, true)).toBe('#7');
    // At 7 stones the tables have no distance: the result is shown without a number.
    const seven: PositionEval[] = [];
    analyse((l) => e.command(l), { startFen: 'BB3/5/5/2W2/WWWW1 w 0 1 -', moves: [], options: {}, movetimeMs: 30, exactMs: 500, proofOnly: true }, (p) => (seven[p.ply] = p), false);
    expect(seven[0].proof?.distance).toBeUndefined();
    // ...but the search for the shortest win finds the length, and it agrees with the table for the 6-stone result of the same line.
    expect(seven[0].score?.kind).toBe('win');
    expect((seven[0].score as { far?: true }).far).toBeUndefined();
    expect(scoreText(seven[0].score, 1, true)).toMatch(/^#\d+$/);
    // A proof that gets no time stays unknown: no stone count in its place.
    const start = new Game({ variant: 'dimy' });
    const cut = analyseAll(e, start, { exactMs: 1, exactFirstMs: 1, proofCapMs: 1 });
    expect(cut[0].score).toBeNull();
  }, 120000);
});

import { toPointPath, type Move } from '@fanorona/rules';
function require_path(g: Game, m: Move): string {
  return toPointPath(g.position, m);
}
