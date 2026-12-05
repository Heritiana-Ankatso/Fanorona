/**
 * Positions and the FEN-style text form (spec section 11).
 * Example (tsivy start): "BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 -"
 * In Fanoron-telo a lowercase w/b is a stone that has not moved since it was placed.
 */
import { geometry, variantForSize, type Geometry } from './board.js';
import type { RuleOptions, Variant } from './options.js';

export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export type Color = typeof WHITE | typeof BLACK;

export const other = (c: Color): Color => (c === WHITE ? BLACK : WHITE);

export interface Position {
  readonly variant: Variant;
  readonly geo: Geometry;
  /** One entry per point: EMPTY, WHITE or BLACK. Treat as read-only; moves return new positions. */
  readonly board: Uint8Array;
  readonly turn: Color;
  /** Plies in a row without a capture. */
  readonly noCapture: number;
  /** Full move number, starting at 1, incremented after Black moves. */
  readonly moveNumber: number;
  /** Rule flag 'o': opening-single-step (D2) is in force for this game. */
  readonly openingSingleStep: boolean;
  /** Vela game in phase 1: the colour of the vela side, or 0. */
  readonly vela: Color | 0;
  /** Fanoron-telo: bit c set when the stone on point c has not moved since it was placed (lowercase in FEN). */
  readonly unmoved: number;
}

export const START_FEN = {
  tsivy: 'BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 -',
  dimy: 'BBBBB/BBBBB/BW1BW/WWWWW/WWWWW w 0 1 -',
  telo: '3/3/3 w 0 1 -',
  /** Fanoron-telo with the stones already on the back rows (option teloStart 'rows'); lowercase = not moved yet. */
  teloRows: 'bbb/3/www w 0 1 -',
  /** D8 alternative: Fanoron-telo as a 4-stone capture game (Ludos Africa). */
  teloCapture: 'BBB/B1W/WWW w 0 1 -',
} as const;

export function startFen(variant: Variant, opts?: Partial<Pick<RuleOptions, 'teloVariant' | 'teloStart'>>): string {
  if (variant === 'telo' && opts?.teloVariant === 'capture') return START_FEN.teloCapture;
  if (variant === 'telo' && opts?.teloStart === 'rows') return START_FEN.teloRows;
  return START_FEN[variant];
}

export function parseFen(fen: string): Position {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 2) throw new Error(`Bad FEN: ${fen}`);
  const [boardPart, side, nc = '0', mn = '1', flags = '-'] = parts;
  const ranks = boardPart.split('/');
  const rows: number[][] = [];
  // 1 or 2 for a stone, 5 or 6 (colour + 4) for a stone not yet moved.
  for (const rank of ranks) {
    const row: number[] = [];
    for (const ch of rank) {
      if (ch === 'W') row.push(WHITE);
      else if (ch === 'B') row.push(BLACK);
      else if (ch === 'w') row.push(WHITE + 4);
      else if (ch === 'b') row.push(BLACK + 4);
      else if (/[1-9]/.test(ch)) for (let i = 0; i < Number(ch); i++) row.push(EMPTY);
      else throw new Error(`Bad FEN character '${ch}' in ${fen}`);
    }
    rows.push(row);
  }
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (rows.some((r) => r.length !== width)) throw new Error(`FEN ranks differ in length: ${fen}`);
  const variant = variantForSize(width, height);
  const geo = geometry(width, height);
  const board = new Uint8Array(geo.size);
  let unmoved = 0;
  // FEN lists rank 5 (top) first.
  rows.forEach((row, i) =>
    row.forEach((v, f) => {
      const c = (height - 1 - i) * width + f;
      board[c] = v & 3;
      if (v > 3) {
        if (c > 30) throw new Error(`Unmoved stones are only for Fanoron-telo: ${fen}`);
        unmoved |= 1 << c;
      }
    }),
  );
  if (side !== 'w' && side !== 'b') throw new Error(`Bad side to move '${side}' in ${fen}`);
  let vela: Color | 0 = 0;
  const vm = /v([WB])/.exec(flags);
  if (vm) vela = vm[1] === 'W' ? WHITE : BLACK;
  return {
    variant,
    geo,
    board,
    turn: side === 'w' ? WHITE : BLACK,
    noCapture: Number(nc) || 0,
    moveNumber: Number(mn) || 1,
    openingSingleStep: flags.includes('o'),
    vela,
    unmoved,
  };
}

export function toFen(pos: Position): string {
  const { width, height } = pos.geo;
  const ranks: string[] = [];
  for (let r = height - 1; r >= 0; r--) {
    let s = '';
    let run = 0;
    for (let f = 0; f < width; f++) {
      const v = pos.board[r * width + f];
      if (v === EMPTY) { run++; continue; }
      if (run) { s += run; run = 0; }
      const c = r * width + f;
      const ch = v === WHITE ? 'W' : 'B';
      s += c < 31 && pos.unmoved & (1 << c) ? ch.toLowerCase() : ch;
    }
    if (run) s += run;
    ranks.push(s);
  }
  let flags = '';
  if (pos.openingSingleStep) flags += 'o';
  if (pos.vela) flags += pos.vela === WHITE ? 'vW' : 'vB';
  return `${ranks.join('/')} ${pos.turn === WHITE ? 'w' : 'b'} ${pos.noCapture} ${pos.moveNumber} ${flags || '-'}`;
}

/** Key for repetition: the board and side to move (and the vela phase and unmoved telo stones, which change the legal moves). */
export function positionKey(pos: Position): string {
  let s = pos.turn === WHITE ? 'w' : 'b';
  if (pos.vela) s += pos.vela;
  for (let i = 0; i < pos.board.length; i++) s += pos.board[i];
  if (pos.unmoved) s += `u${pos.unmoved}`;
  return s;
}

export function countStones(pos: Position, color: Color): number {
  let n = 0;
  for (let i = 0; i < pos.board.length; i++) if (pos.board[i] === color) n++;
  return n;
}
