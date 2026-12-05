import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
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
