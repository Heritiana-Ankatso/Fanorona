import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Game, loadRecord, toFen } from '@fanorona/rules';
import { analyse, judge, scoreText, type PositionEval } from '../src/analysis';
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

  // Needs the 6-stone tables (npm run tables -w apps/web); skipped without them.
  const tables = new URL('../public/tables/dimy-6.ftb.gz', import.meta.url);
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

import { toPointPath, type Move } from '@fanorona/rules';
function require_path(g: Game, m: Move): string {
  return toPointPath(g.position, m);
}
