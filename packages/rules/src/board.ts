/**
 * Board geometry for the three Fanorona boards (spec section 1).
 * Points are indexed cell = rank * width + file, with file 0 = 'a' and rank 0 = '1',
 * seen from White's side. A point is strong when (file + rank) is even
 * (the same as the spec's 1-based rule); strong points also have diagonal lines.
 */
import type { Variant } from './options.js';

/** Directions as numeric-keypad digits (spec section 11). */
export type Dir = 1 | 2 | 3 | 4 | 6 | 7 | 8 | 9;
export const DIRS: readonly Dir[] = [7, 8, 9, 4, 6, 1, 2, 3];
export const DIR_DELTA: Readonly<Record<Dir, readonly [number, number]>> = {
  7: [-1, 1], 8: [0, 1], 9: [1, 1],
  4: [-1, 0], 6: [1, 0],
  1: [-1, -1], 2: [0, -1], 3: [1, -1],
};
export const OPPOSITE: Readonly<Record<Dir, Dir>> = { 7: 3, 8: 2, 9: 1, 4: 6, 6: 4, 1: 9, 2: 8, 3: 7 };
export const DIR_ARROW: Readonly<Record<Dir, string>> = { 7: '↖', 8: '↑', 9: '↗', 4: '←', 6: '→', 1: '↙', 2: '↓', 3: '↘' };

export interface Geometry {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** next[cell * 10 + dir] = neighbouring cell along a line, or -1. */
  readonly next: Int16Array;
}

export const DIMENSIONS: Readonly<Record<Variant, readonly [number, number]>> = {
  telo: [3, 3],
  dimy: [5, 5],
  tsivy: [9, 5],
};

const cache = new Map<string, Geometry>();

export function geometry(width: number, height: number): Geometry {
  const key = `${width}x${height}`;
  let g = cache.get(key);
  if (g) return g;
  const size = width * height;
  const next = new Int16Array(size * 10).fill(-1);
  for (let c = 0; c < size; c++) {
    const f = c % width;
    const r = (c - f) / width;
    const strong = (f + r) % 2 === 0;
    for (const d of DIRS) {
      const [df, dr] = DIR_DELTA[d];
      if (df !== 0 && dr !== 0 && !strong) continue;
      const nf = f + df;
      const nr = r + dr;
      if (nf < 0 || nf >= width || nr < 0 || nr >= height) continue;
      next[c * 10 + d] = nr * width + nf;
    }
  }
  g = { width, height, size, next };
  cache.set(key, g);
  return g;
}

export function geometryFor(variant: Variant): Geometry {
  const [w, h] = DIMENSIONS[variant];
  return geometry(w, h);
}

export function variantForSize(width: number, height: number): Variant {
  if (width === 9 && height === 5) return 'tsivy';
  if (width === 5 && height === 5) return 'dimy';
  if (width === 3 && height === 3) return 'telo';
  throw new Error(`No Fanorona game is played on a ${width}x${height} board`);
}

export function isStrong(g: Geometry, cell: number): boolean {
  const f = cell % g.width;
  const r = (cell - f) / g.width;
  return (f + r) % 2 === 0;
}

export function squareName(g: Geometry, cell: number): string {
  const f = cell % g.width;
  const r = (cell - f) / g.width;
  return String.fromCharCode(97 + f) + String(r + 1);
}

export function parseSquare(g: Geometry, name: string): number {
  const m = /^([a-i])([1-5])$/.exec(name);
  if (!m) return -1;
  const f = m[1].charCodeAt(0) - 97;
  const r = Number(m[2]) - 1;
  if (f >= g.width || r >= g.height) return -1;
  return r * g.width + f;
}

/** Direction from cell a to adjacent cell b along a line, or 0 if they are not joined. */
export function dirBetween(g: Geometry, a: number, b: number): Dir | 0 {
  for (const d of DIRS) if (g.next[a * 10 + d] === b) return d;
  return 0;
}

/** The 8 lines of the 3 x 3 board used for three-in-a-row in Fanoron-telo (spec section 10). */
export const TELO_LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];
