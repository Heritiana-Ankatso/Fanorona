/**
 * Move generation and move application (spec sections 3–7, 9, 10).
 *
 * Because a player may stop a capture chain after any capturing step (D3), every
 * stopping point is a separate legal move: "b2 6A" and "b2 6A8A" are two moves.
 */
import { DIRS, OPPOSITE, TELO_LINES, type Dir } from './board.js';
import { countStones, EMPTY, other, type Color, type Position } from './position.js';
import { DEFAULT_OPTIONS, type RuleOptions } from './options.js';

export type CaptureKind = 'A' | 'W';

export interface Step {
  readonly dir: Dir;
  /** 'A' approach, 'W' withdrawal, null for a non-capturing step (paika, telo movement, vela side). */
  readonly cap: CaptureKind | null;
}

export type Move =
  | { readonly type: 'drop'; readonly to: number }
  | { readonly type: 'move'; readonly from: number; readonly steps: readonly Step[] };

export interface MoveResult {
  readonly position: Position;
  /** Captured points, in the order they were removed. */
  readonly captured: number[];
  /** Points the stone stood on, starting point first. For a drop, just the point. */
  readonly path: number[];
}

const nb = (pos: Position, cell: number, d: Dir): number => pos.geo.next[cell * 10 + d];

/** Points captured along a line starting at `start` and running in direction `d`. */
function lineFrom(pos: Position, board: Uint8Array, start: number, d: Dir, opp: Color, limit: number): number[] {
  const out: number[] = [];
  let c = start;
  while (c >= 0 && board[c] === opp && out.length < limit) {
    out.push(c);
    c = nb(pos, c, d);
  }
  return out;
}

/** First stone of the line a step from `p` in direction `d` would capture, or -1. */
function target(pos: Position, board: Uint8Array, p: number, d: Dir, cap: CaptureKind): number {
  if (cap === 'A') {
    const q = nb(pos, p, d);
    return q < 0 ? -1 : nb(pos, q, d);
  }
  return nb(pos, p, OPPOSITE[d]);
}

function capturedBy(pos: Position, board: Uint8Array, p: number, d: Dir, cap: CaptureKind, opp: Color, limit: number): number[] {
  const t = target(pos, board, p, d, cap);
  if (t < 0) return [];
  return lineFrom(pos, board, t, cap === 'A' ? d : OPPOSITE[d], opp, limit);
}

export function isTeloRow(pos: Position, opts: RuleOptions): boolean {
  return pos.variant === 'telo' && opts.teloVariant === 'row';
}

/** Three in a row for `color`; with teloLineNeedsMoved, only stones that have moved since placement count. */
export function hasThreeInRow(pos: Position, color: Color, opts: RuleOptions = DEFAULT_OPTIONS): boolean {
  const b = pos.board;
  const fresh = opts.teloLineNeedsMoved ? pos.unmoved : 0;
  return TELO_LINES.some(([x, y, z]) => {
    if (b[x] !== color || b[y] !== color || b[z] !== color) return false;
    const m = (1 << x) | (1 << y) | (1 << z);
    // With teloLineNeedsMoved every stone must have moved; with the rows start, the untouched starting row never counts.
    if (fresh & m) return false;
    return !(opts.teloStart === 'rows' && (pos.unmoved & m) === m);
  });
}

export function velaThreshold(pos: Position, opts: RuleOptions): number {
  return pos.variant === 'dimy' ? opts.velaThresholdDimy : pos.variant === 'tsivy' ? opts.velaThresholdTsivy : 0;
}

/** Vela phase 1 (vela side restricted) is active while the vela side keeps more stones than the threshold. */
export function velaPhase1(pos: Position, opts: RuleOptions = DEFAULT_OPTIONS): boolean {
  return pos.vela !== 0 && countStones(pos, pos.vela) > velaThreshold(pos, opts);
}

/** Does `color` have any capturing first step on `board`? */
function hasCapture(pos: Position, board: Uint8Array, color: Color): boolean {
  const opp = other(color);
  for (let s = 0; s < board.length; s++) {
    if (board[s] !== color) continue;
    for (const d of DIRS) {
      const q = nb(pos, s, d);
      if (q < 0 || board[q] !== EMPTY) continue;
      for (const cap of ['A', 'W'] as const) {
        const t = target(pos, board, s, d, cap);
        if (t >= 0 && board[t] === opp) return true;
      }
    }
  }
  return false;
}

/** True if the side to move must capture this turn (used by the UI). */
/**
 * Vela phase 1, vela side to move and bound to leave a capture: it has non-capturing steps, but none leaves
 * the attacker a capture. It then loses, whatever the blockade rule says.
 */
export function velaCannotLeaveCapture(pos: Position, opts: RuleOptions): boolean {
  if (!velaPhase1(pos, opts) || pos.turn !== pos.vela) return false;
  const mustLeave = opts.velaStyle === 'smith' ? opts.velaNoCapture === 'vela-loses' : opts.velaMustLeaveCapture;
  if (!mustLeave) return false;
  const steps: Move[] = [];
  simpleSteps(pos, steps);
  return steps.length > 0;
}

export function mustCapture(pos: Position, opts: RuleOptions): boolean {
  if (isTeloRow(pos, opts)) return false;
  if (velaPhase1(pos, opts) && pos.turn === pos.vela) return false;
  return hasCapture(pos, pos.board, pos.turn);
}

function simpleSteps(pos: Position, out: Move[]): void {
  const me = pos.turn;
  for (let s = 0; s < pos.board.length; s++) {
    if (pos.board[s] !== me) continue;
    for (const d of DIRS) {
      const q = nb(pos, s, d);
      if (q >= 0 && pos.board[q] === EMPTY) out.push({ type: 'move', from: s, steps: [{ dir: d, cap: null }] });
    }
  }
}

function captureMoves(pos: Position, opts: RuleOptions, singleStep: boolean, singleStone: boolean, out: Move[]): void {
  const board = pos.board.slice();
  const me = pos.turn;
  const opp = other(me);
  const limit = singleStone ? 1 : Infinity;
  const visited: number[] = [];

  const rec = (from: number, cur: number, d: Dir, cap: CaptureKind, steps: Step[]): void => {
    const q = nb(pos, cur, d);
    const caps = capturedBy(pos, board, cur, d, cap, opp, limit);
    for (const c of caps) board[c] = EMPTY;
    board[cur] = EMPTY;
    board[q] = me;
    visited.push(q);
    const chain = [...steps, { dir: d, cap }];

    const conts: [Dir, CaptureKind][] = [];
    if (!singleStep) {
      for (const d2 of DIRS) {
        if (d2 === d) continue; // no two consecutive steps in the same direction
        const q2 = nb(pos, q, d2);
        if (q2 < 0 || board[q2] !== EMPTY || visited.includes(q2)) continue; // no revisiting
        for (const cap2 of ['A', 'W'] as const) {
          if (opts.directionRule === 'alternate' && cap2 === cap) continue;
          const t = target(pos, board, q, d2, cap2);
          if (t >= 0 && board[t] === opp) conts.push([d2, cap2]);
        }
      }
    }
    if (!opts.compulsoryContinuation || conts.length === 0) out.push({ type: 'move', from, steps: chain });
    for (const [d2, cap2] of conts) rec(from, q, d2, cap2, chain);

    visited.pop();
    board[q] = EMPTY;
    board[cur] = me;
    for (const c of caps) board[c] = opp;
  };

  for (let s = 0; s < board.length; s++) {
    if (board[s] !== me) continue;
    for (const d of DIRS) {
      const q = nb(pos, s, d);
      if (q < 0 || board[q] !== EMPTY) continue;
      for (const cap of ['A', 'W'] as const) {
        const t = target(pos, board, s, d, cap);
        if (t < 0 || board[t] !== opp) continue;
        visited.length = 0;
        visited.push(s);
        rec(s, s, d, cap, []);
      }
    }
  }
}

/** All legal moves for the side to move. Empty when the game is over or the side is blockaded. */
export function legalMoves(pos: Position, opts: RuleOptions): Move[] {
  const out: Move[] = [];
  const me = pos.turn;

  if (isTeloRow(pos, opts)) {
    if (hasThreeInRow(pos, other(me), opts) || hasThreeInRow(pos, me, opts)) return out;
    if (countStones(pos, me) < 3) {
      const first = pos.board.every((v) => v === EMPTY);
      for (let c = 0; c < pos.board.length; c++) {
        if (pos.board[c] !== EMPTY) continue;
        if (first && opts.teloNoCenterOpening && c === 4) continue; // b2
        out.push({ type: 'drop', to: c });
      }
    } else {
      simpleSteps(pos, out);
    }
    return out;
  }

  if (countStones(pos, other(me)) === 0) return out;

  if (velaPhase1(pos, opts)) {
    if (me === pos.vela) {
      // The vela side may not capture: non-capturing steps only.
      const steps: Move[] = [];
      simpleSteps(pos, steps);
      const mustLeave = opts.velaStyle === 'smith' ? opts.velaNoCapture === 'vela-loses' : opts.velaMustLeaveCapture;
      if (!mustLeave) return steps;
      // The vela side must leave the attacker a capture (no such move = it loses, as a blockade).
      return steps.filter((m) => hasCapture(pos, applyMove(pos, m, opts).position.board, other(me)));
    }
    if (opts.velaStyle !== 'smith') {
      captureMoves(pos, opts, false, false, out);
      if (!out.length) simpleSteps(pos, out);
      return out;
    }
    // Attacker: one step, exactly one stone.
    captureMoves(pos, opts, true, true, out);
    if (out.length) return out;
    simpleSteps(pos, out); // only reachable with 'vela-ends' or an unusual position; the phase ends
    return out;
  }

  const single = pos.openingSingleStep && pos.moveNumber === 1;
  captureMoves(pos, opts, single, false, out);
  if (out.length) return out;
  simpleSteps(pos, out);
  return out;
}

/** Apply a move without checking legality. Use Game.play or legalMoves to validate. */
export function applyMove(pos: Position, move: Move, opts: RuleOptions = DEFAULT_OPTIONS): MoveResult {
  const board = pos.board.slice();
  const me = pos.turn;
  const opp = other(me);
  const captured: number[] = [];
  const path: number[] = [];
  const attackerInVela = opts.velaStyle === 'smith' && velaPhase1(pos, opts) && me !== pos.vela;

  let unmoved = pos.unmoved;
  if (move.type === 'drop') {
    board[move.to] = me;
    path.push(move.to);
    if (move.to < 31) unmoved |= 1 << move.to;
  } else {
    if (move.from < 31) unmoved &= ~(1 << move.from);
    let cur = move.from;
    path.push(cur);
    for (const st of move.steps) {
      const q = nb(pos, cur, st.dir);
      if (st.cap) {
        const caps = capturedBy(pos, board, cur, st.dir, st.cap, opp, attackerInVela ? 1 : Infinity);
        for (const c of caps) board[c] = EMPTY;
        captured.push(...caps);
      }
      board[cur] = EMPTY;
      board[q] = me;
      cur = q;
      path.push(cur);
    }
  }

  // Smith style with 'vela-ends': an attacker without a capture ends the vela phase for good.
  const vela = attackerInVela && captured.length === 0 ? 0 : pos.vela;

  return {
    position: {
      ...pos,
      board,
      turn: opp,
      noCapture: captured.length ? 0 : pos.noCapture + 1,
      moveNumber: me === 2 ? pos.moveNumber + 1 : pos.moveNumber,
      vela,
      unmoved,
    },
    captured,
    path,
  };
}

export function movesEqual(a: Move, b: Move): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'drop') return a.to === (b as typeof a).to;
  const bm = b as typeof a;
  return a.from === bm.from && a.steps.length === bm.steps.length && a.steps.every((s, i) => s.dir === bm.steps[i].dir && s.cap === bm.steps[i].cap);
}

/** Count leaf moves to a given depth (every stopping point of a chain is a separate move). */
export function perft(pos: Position, opts: RuleOptions, depth: number): number {
  if (depth === 0) return 1;
  const moves = legalMoves(pos, opts);
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(applyMove(pos, m, opts).position, opts, depth - 1);
  return n;
}
