/**
 * Placeholder computer player, used until the Rust engine's WASM build (engine/) is ready.
 * Plain alpha-beta on the shared rules core. Same interface the engine will provide:
 * a FEN plus options and a level in, a move in stored direction notation out.
 */
import {
  applyMove, countStones, isStrong, isTeloRow, legalMoves, other, parseFen,
  positionKey, positionResult, TELO_LINES, toStored, type Move, type Position, type RuleOptions,
} from '@fanorona/rules';

export interface Level {
  readonly id: number;
  readonly name: string;
  readonly depth: number;
  readonly timeMs: number;
  /** Chance of playing a random move instead of the searched one. */
  readonly blunder: number;
}

// Guess: five levels; names and strengths to be tuned once the real engine lands.
export const LEVELS: readonly Level[] = [
  { id: 1, name: 'Beginner', depth: 1, timeMs: 200, blunder: 0.6 },
  { id: 2, name: 'Casual', depth: 1, timeMs: 300, blunder: 0.15 },
  { id: 3, name: 'Club', depth: 3, timeMs: 800, blunder: 0 },
  { id: 4, name: 'Strong', depth: 5, timeMs: 1500, blunder: 0 },
  { id: 5, name: 'Expert', depth: 20, timeMs: 3000, blunder: 0 },
];

const WIN = 100000;

function evaluate(pos: Position, opts: RuleOptions): number {
  const me = pos.turn;
  const opp = other(me);
  if (isTeloRow(pos, opts)) {
    let s = 0;
    for (const [a, b, c] of TELO_LINES) {
      const cells = [pos.board[a], pos.board[b], pos.board[c]];
      const mine = cells.filter((x) => x === me).length;
      const theirs = cells.filter((x) => x === opp).length;
      if (theirs === 0) s += mine * mine;
      if (mine === 0) s -= theirs * theirs;
    }
    if (pos.board[4] === me) s += 3;
    else if (pos.board[4] === opp) s -= 3;
    return s;
  }
  let s = (countStones(pos, me) - countStones(pos, opp)) * 100;
  for (let c = 0; c < pos.board.length; c++) {
    const v = pos.board[c];
    if (!v) continue;
    const bonus = isStrong(pos.geo, c) ? 3 : 0;
    s += v === me ? bonus : -bonus;
  }
  return s;
}

interface Ctx {
  opts: RuleOptions;
  deadline: number;
  nodes: number;
  stopped: boolean;
}

function ordered(pos: Position, moves: Move[], opts: RuleOptions): { move: Move; next: Position; gain: number }[] {
  return moves
    .map((move) => {
      const r = applyMove(pos, move, opts);
      return { move, next: r.position, gain: r.captured.length };
    })
    .sort((a, b) => b.gain - a.gain);
}

function negamax(pos: Position, depth: number, alpha: number, beta: number, ply: number, ctx: Ctx): number {
  if ((++ctx.nodes & 1023) === 0 && performance.now() > ctx.deadline) ctx.stopped = true;
  if (ctx.stopped) return 0;
  const moves = legalMoves(pos, ctx.opts);
  const res = positionResult(pos, ctx.opts, moves);
  if (res) return res.winner === 0 ? 0 : res.winner === pos.turn ? WIN - ply : -(WIN - ply);
  if (depth <= 0) return evaluate(pos, ctx.opts);
  let best = -Infinity;
  for (const { next } of ordered(pos, moves, ctx.opts)) {
    const v = -negamax(next, depth - 1, -beta, -alpha, ply + 1, ctx);
    if (ctx.stopped) return 0;
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

export interface SearchResult {
  move: string;
  score: number;
  depth: number;
  nodes: number;
}

export function chooseMove(fen: string, opts: RuleOptions, levelId: number, avoidKeys: string[] = []): SearchResult | null {
  const level = LEVELS.find((l) => l.id === levelId) ?? LEVELS[2];
  const pos = parseFen(fen);
  const moves = legalMoves(pos, opts);
  if (!moves.length) return null;
  if (Math.random() < level.blunder) {
    const m = moves[Math.floor(Math.random() * moves.length)];
    return { move: toStored(pos, m), score: 0, depth: 0, nodes: 0 };
  }
  const ctx: Ctx = { opts, deadline: performance.now() + level.timeMs, nodes: 0, stopped: false };
  let root = ordered(pos, moves, opts);
  let bestMove = root[0].move;
  let bestScore = -Infinity;
  let reached = 0;
  for (let depth = 1; depth <= level.depth; depth++) {
    let alpha = -Infinity;
    const scored: { m: (typeof root)[number]; v: number }[] = [];
    for (const m of root) {
      let v = -negamax(m.next, depth - 1, -Infinity, -alpha, 1, ctx);
      if (ctx.stopped) break;
      // Mild preference against repeating positions when not losing.
      if (avoidKeys.length && v >= 0 && repeats(m.next, avoidKeys)) v -= 50;
      scored.push({ m, v });
      if (v > alpha) alpha = v;
    }
    if (ctx.stopped && scored.length === 0) break;
    scored.sort((a, b) => b.v - a.v);
    // Random choice among equal best moves keeps games varied.
    const top = scored.filter((s) => s.v === scored[0].v);
    const pick = top[Math.floor(Math.random() * top.length)];
    bestMove = pick.m.move;
    bestScore = pick.v;
    reached = depth;
    if (ctx.stopped || Math.abs(bestScore) > WIN - 100) break;
    root = [pick.m, ...scored.filter((s) => s !== pick).map((s) => s.m)];
  }
  return { move: toStored(pos, bestMove), score: bestScore, depth: reached, nodes: ctx.nodes };
}

function repeats(pos: Position, keys: string[]): boolean {
  return keys.includes(positionKey(pos));
}
