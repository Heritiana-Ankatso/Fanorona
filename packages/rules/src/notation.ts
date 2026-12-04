/**
 * Move notation (spec section 11).
 * Stored (files, engines): direction notation, "f2 7A", "b2 6A8A", "e2 8", "@b2".
 * Shown to people: point path, "f2-e3A", "b2-c2A-c3A", "e2-e3", "@b2".
 */
import { DIR_ARROW, dirBetween, parseSquare, squareName } from './board.js';
import { legalMoves, movesEqual, type Move } from './moves.js';
import type { Position } from './position.js';
import type { RuleOptions } from './options.js';

export function toStored(pos: Position, move: Move): string {
  if (move.type === 'drop') return '@' + squareName(pos.geo, move.to);
  return `${squareName(pos.geo, move.from)} ${move.steps.map((s) => s.dir + (s.cap ?? '')).join('')}`;
}

export function toArrows(pos: Position, move: Move): string {
  if (move.type === 'drop') return '@' + squareName(pos.geo, move.to);
  return `${squareName(pos.geo, move.from)} ${move.steps.map((s) => DIR_ARROW[s.dir] + (s.cap ?? '')).join(' ')}`;
}

export function toPointPath(pos: Position, move: Move): string {
  if (move.type === 'drop') return '@' + squareName(pos.geo, move.to);
  let cur = move.from;
  let s = squareName(pos.geo, cur);
  for (const st of move.steps) {
    cur = pos.geo.next[cur * 10 + st.dir];
    s += '-' + squareName(pos.geo, cur) + (st.cap ?? '');
  }
  return s;
}

const STORED_RE = /^([a-i][1-5]) ((?:[1-46-9][AW]?)+)$/;
const POINT_RE = /^[a-i][1-5](?:-[a-i][1-5][AW]?)+$/;
const DROP_RE = /^@([a-c][1-3])$/;

/** Parse a move without checking legality. Point path without A/W leaves cap null (see parseLegal). */
export function parseMove(pos: Position, text: string): Move | null {
  const t = text.trim();
  let m = DROP_RE.exec(t);
  if (m) {
    const to = parseSquare(pos.geo, m[1]);
    return to < 0 ? null : { type: 'drop', to };
  }
  m = STORED_RE.exec(t);
  if (m) {
    const from = parseSquare(pos.geo, m[1]);
    if (from < 0) return null;
    const steps = [...m[2].matchAll(/([1-46-9])([AW]?)/g)].map((x) => ({
      dir: Number(x[1]) as 1 | 2 | 3 | 4 | 6 | 7 | 8 | 9,
      cap: (x[2] || null) as 'A' | 'W' | null,
    }));
    return { type: 'move', from, steps };
  }
  if (POINT_RE.test(t)) {
    const parts = t.split('-');
    const from = parseSquare(pos.geo, parts[0]);
    if (from < 0) return null;
    const steps = [];
    let cur = from;
    for (const p of parts.slice(1)) {
      const sq = parseSquare(pos.geo, p.slice(0, 2));
      if (sq < 0) return null;
      const dir = dirBetween(pos.geo, cur, sq);
      if (!dir) return null;
      steps.push({ dir, cap: (p[2] || null) as 'A' | 'W' | null });
      cur = sq;
    }
    return { type: 'move', from, steps };
  }
  return null;
}

/**
 * Parse a move in either notation and return the matching legal move, or null.
 * In point path the A/W mark may be left out when only one reading is legal.
 */
export function parseLegal(pos: Position, opts: RuleOptions, text: string): Move | null {
  const parsed = parseMove(pos, text);
  if (!parsed) return null;
  const legal = legalMoves(pos, opts);
  const exact = legal.find((m) => movesEqual(m, parsed));
  if (exact) return exact;
  if (parsed.type !== 'move' || !POINT_RE.test(text.trim())) return null;
  const loose = legal.filter(
    (m) =>
      m.type === 'move' &&
      m.from === parsed.from &&
      m.steps.length === parsed.steps.length &&
      m.steps.every((s, i) => s.dir === parsed.steps[i].dir && (parsed.steps[i].cap === null || parsed.steps[i].cap === s.cap)),
  );
  return loose.length === 1 ? loose[0] : null;
}
