import { describe, expect, it } from 'vitest';
import { parseFen, parseMove, toStored, withDefaults } from '@fanorona/rules';
import { lineCaptures, patternOf } from '../src/patterns';

const opts = withDefaults({});
/** Point paths -> stored moves, played from `fen`. */
function stored(fen: string, paths: string[]): string[] {
  const out: string[] = [];
  let pos = parseFen(fen);
  for (const p of paths) {
    const m = parseMove(pos, p)!;
    out.push(toStored(pos, m));
    pos = applyIt(pos, m);
  }
  return out;
}
import { applyMove, type Move, type Position } from '@fanorona/rules';
const applyIt = (p: Position, m: Move) => applyMove(p, m, opts).position;

describe('pattern names in the analysis', () => {
  // The Learn diagram "The bait in its simplest form".
  const fen = '5/5/3BB/W2B1/3W1 w 0 20 -';
  const line = stored(fen, ['a2-b2', 'd2-c2A', 'd1-d2A-e2W-e1W']);

  it('counts the stones of a line', () => {
    expect(lineCaptures(parseFen(fen), opts, line)).toEqual([0, 1, 3]);
  });

  it('names a bait', () => {
    expect(patternOf({ pos: parseFen(fen), opts, played: line[0], replyLine: line.slice(1), bestLine: line, bad: false, good: true })).toBe('bait');
  });

  it('names a missed bait', () => {
    const pos = parseFen(fen);
    const other = stored(fen, ['d1-e1'])[0];
    expect(patternOf({ pos, opts, played: other, replyLine: [], bestLine: line, bad: true, good: false })).toBe('missed-bait');
  });

  it('names stepping into a chain', () => {
    // Black's capture d2-c2A lands on c2, where White's chain starts (the app skips forced moves).
    const after = applyIt(parseFen(fen), parseMove(parseFen(fen), 'a2-b2')!);
    expect(patternOf({ pos: after, opts, played: line[1], replyLine: line.slice(2), bestLine: [], bad: true, good: false })).toBe('step-in');
  });
});
