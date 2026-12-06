/**
 * Names the tactical pattern behind a move, for the Analyse view: the patterns taught in
 * Learn ("Patterns to watch") and counted by the strategy study (study/patterns.py).
 *
 * - bait: a stone is offered, the opponent must capture it, and a bigger chain follows.
 * - step-in: the moved stone lands where the opponent's reply captures it, in a chain.
 * - greedy: the biggest capture available, and it loses material.
 *
 * Pure code on the rules core, from the engine's lines (stored notation).
 */
import { applyMove, legalMoves, parseLegal, type Move, type Position, type RuleOptions } from '@fanorona/rules';

export type Pattern =
  /** The move was a bait that wins material. */
  | 'bait'
  /** The move fell for the opponent's bait. */
  | 'fell-for-bait'
  /** A bait was available and the move missed it. */
  | 'missed-bait'
  | 'step-in'
  | 'greedy';

/** Learn lesson for each pattern (learn.html#id). */
export const PATTERN_LESSON: Record<Pattern, string> = {
  bait: 'pattern-bait',
  'fell-for-bait': 'pattern-bait',
  'missed-bait': 'pattern-bait',
  'step-in': 'pattern-step-in',
  greedy: 'pattern-greedy',
};

/** Stones captured by each move of a line, played from `pos`; stops at the first move that does not parse. */
export function lineCaptures(pos: Position, opts: RuleOptions, line: readonly string[], max = 5): number[] {
  const out: number[] = [];
  let p = pos;
  for (const s of line.slice(0, max)) {
    const m = parseLegal(p, opts, s);
    if (!m) break;
    const r = applyMove(p, m, opts);
    out.push(r.captured.length);
    p = r.position;
  }
  return out;
}

/**
 * A line wins by a bait: the first move offers a stone (the reply must capture,
 * at least one), and the move after takes at least two more than were given.
 * `caps` = stones taken by each move of the line, the baiting move first.
 */
export function isBaitLine(caps: readonly number[]): boolean {
  const c1 = caps[1] ?? 0;
  const c2 = caps[2] ?? 0;
  return c1 >= 1 && c2 >= c1 + 2;
}

export interface PatternInput {
  pos: Position;
  opts: RuleOptions;
  /** The move played, stored notation. */
  played: string;
  /** The engine's line after the move (the opponent's best reply first), or []. */
  replyLine: readonly string[];
  /** The engine's line in the position before the move (its best move first), or []. */
  bestLine: readonly string[];
  /** The move lost material or the result (a mistake, blunder or missed win). */
  bad: boolean;
  /** The move was the best or a good move. */
  good: boolean;
}

/** The pattern behind a move, if one of the taught patterns fits; null otherwise. */
export function patternOf(x: PatternInput): Pattern | null {
  if (x.pos.variant === 'telo') return null;
  const move = parseLegal(x.pos, x.opts, x.played);
  if (!move || move.type !== 'move') return null;
  const r = applyMove(x.pos, move, x.opts);
  const mine = r.captured.length;
  const reply = lineCaptures(r.position, x.opts, x.replyLine, 4);

  if (x.good) {
    // Our move offers a stone, the opponent must take it, we take two more than we gave.
    return isBaitLine([mine, ...reply]) ? 'bait' : null;
  }
  if (!x.bad) return null;

  // The opponent's reply was a bait: we must capture, then they take more.
  if (isBaitLine(reply)) return 'fell-for-bait';

  // The reply captures our moved stone where it landed, in a chain of two or more.
  if (reply[0] >= 2) {
    const rm = parseLegal(r.position, x.opts, x.replyLine[0]);
    if (rm && applyMove(r.position, rm, x.opts).captured.includes(r.path[r.path.length - 1])) return 'step-in';
  }

  // The biggest capture (and the only one that big), among several captures.
  if (mine > 0) {
    const sizes = legalMoves(x.pos, x.opts)
      .filter((m): m is Move & { type: 'move' } => m.type === 'move' && m.steps.some((s) => s.cap))
      .map((m) => applyMove(x.pos, m, x.opts).captured.length);
    const top = Math.max(...sizes);
    if (sizes.length >= 2 && mine === top && sizes.filter((n) => n === top).length === 1) return 'greedy';
  }

  // The engine's best move was a bait and the move played did something else.
  if (x.bestLine.length && x.bestLine[0] !== x.played) {
    const b = parseLegal(x.pos, x.opts, x.bestLine[0]);
    if (b && isBaitLine(lineCaptures(x.pos, x.opts, x.bestLine, 3))) return 'missed-bait';
  }
  return null;
}

export const PATTERN_TEXT: Record<Pattern, string> = {
  bait: 'Bait: a stone offered to open a chain.',
  'fell-for-bait': 'Fell for a bait: the forced capture opens a chain.',
  'missed-bait': 'Missed a bait.',
  'step-in': 'Stepping into a chain.',
  greedy: 'Greedy capture: the biggest capture, taken back with interest.',
};
