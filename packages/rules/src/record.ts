/**
 * Game records (spec section 11): reading and writing PGN-style text.
 *
 *   [Variant "telo"]
 *   [Vela "no"]
 *   1. @b1 @a2 2. @b3 @b2 3. @c3 @c1 4. c3 2 b2 7 ... 17. a3 3 1-0
 *
 * Moves may be in direction notation ("c3 2", "f2 7A", "b2 6A8A"), point path
 * ("f2-e3A", "c3-c2") or drops ("@b2"), mixed freely. Comments in braces or after
 * a semicolon, variations in brackets, NAGs ($2) and marks such as ?! are skipped.
 */
import { BLACK, WHITE, type Color } from './position.js';
import { Game, type GameResult } from './game.js';
import { parseLegal } from './notation.js';
import { withDefaults, type RuleOptions, type Variant } from './options.js';

export interface ParsedRecord {
  readonly tags: Readonly<Record<string, string>>;
  readonly variant: Variant | null;
  /** Move texts, one per ply, as written (direction tokens joined to their point). */
  readonly moves: readonly string[];
  /** Result written in the record: '1-0', '0-1', '1/2-1/2' or '*'. */
  readonly result: string;
}

export class RecordError extends Error {
  constructor(
    message: string,
    /** Index of the ply that failed (0 = first move), when the error is about a move. */
    readonly ply?: number,
  ) {
    super(message);
  }
}

const VARIANT_WORDS: Record<string, Variant> = {
  telo: 'telo', 'fanoron-telo': 'telo', fanorontelo: 'telo',
  dimy: 'dimy', 'fanoron-dimy': 'dimy', fanorondimy: 'dimy',
  sivy: 'tsivy', tsivy: 'tsivy', 'fanoron-tsivy': 'tsivy', fanorontsivy: 'tsivy', fanorona: 'tsivy',
};

export function variantFromTag(v: string | undefined): Variant | null {
  if (!v) return null;
  return VARIANT_WORDS[v.trim().toLowerCase().replace(/\s+/g, '-')] ?? null;
}

const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '½-½', '*']);
const POINT = /^[a-i][1-5]$/;
const DIRS = /^(?:[1-46-9][AW]?)+$/;

/** Split a record into tags and move texts. Does not check that the moves are legal. */
export function parseRecord(text: string): ParsedRecord {
  const tags: Record<string, string> = {};
  let body = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  body = body.replace(/\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/g, (_, k: string, v: string) => {
    tags[k] = v.replace(/\\(.)/g, '$1');
    return '';
  });
  // Comments, variations and annotation glyphs.
  body = body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
  for (let prev = ''; prev !== body; ) {
    prev = body;
    body = body.replace(/\([^()]*\)/g, ' ');
  }
  body = body.replace(/\$\d+/g, ' ');
  // Move numbers: "1.", "15...", "1…", also glued to the move ("1.@b1").
  body = body.replace(/(^|\s)\d+\s*(?:\.\.\.|\.|…)+/g, '$1 ');
  const tokens = body.split(/\s+/).map((t) => t.replace(/[!?]+$/, '')).filter(Boolean);
  const moves: string[] = [];
  let result = tags.Result && RESULTS.has(tags.Result) ? tags.Result : '*';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (RESULTS.has(t)) {
      result = t === '½-½' ? '1/2-1/2' : t;
      continue;
    }
    if (POINT.test(t) && i + 1 < tokens.length && DIRS.test(tokens[i + 1])) {
      moves.push(`${t} ${tokens[i + 1]}`);
      i++;
    } else if (/^@?[a-i][1-5]/.test(t) || /^[a-i][1-5] /.test(t)) {
      moves.push(t);
    } else {
      throw new RecordError(`"${t}" is not a move.`, moves.length);
    }
  }
  return { tags, variant: variantFromTag(tags.Variant), moves, result };
}

export interface LoadedRecord {
  readonly game: Game;
  readonly tags: Readonly<Record<string, string>>;
  readonly variant: Variant;
  /** The result written in the record, applied to the game when the rules do not already end it there. */
  readonly result: string;
}

function yes(v: string | undefined): boolean {
  return !!v && /^(yes|true|1|y|eny|oui)$/i.test(v.trim());
}

/** Fanoron-telo has drops (@b2); otherwise guess the board from the highest file and rank used. */
function guessVariant(moves: readonly string[]): Variant[] {
  if (moves.some((m) => m.startsWith('@'))) return ['telo'];
  let file = 0;
  for (const m of moves) for (const sq of m.matchAll(/([a-i])[1-5]/g)) file = Math.max(file, sq[1].charCodeAt(0) - 97);
  return file > 4 ? ['tsivy'] : ['dimy', 'tsivy'];
}

function play(variant: Variant, rec: ParsedRecord, options: RuleOptions): Game {
  const fen = rec.tags.FEN || rec.tags.Fen || undefined;
  const vela = !fen && yes(rec.tags.Vela) ? (BLACK as Color) : undefined;
  const game = new Game({ variant, fen, options, vela });
  rec.moves.forEach((text, i) => {
    if (game.result) throw new RecordError(`The game is already over before ${moveLabel(game, i)} ${text}.`, i);
    const m = parseLegal(game.position, game.options, text);
    if (!m) throw new RecordError(`${moveLabel(game, i)} ${text} is not a legal move.`, i);
    game.play(m);
  });
  return game;
}

/** "15..." or "4." for the move about to be played. */
function moveLabel(game: Game, _ply: number): string {
  const p = game.position;
  return `${p.moveNumber}${p.turn === WHITE ? '.' : '...'}`;
}

/**
 * Read a record and replay it with the given rules. Throws RecordError with the
 * move that fails. A result written in the record ends the game (resignation or
 * agreed draw) if the moves do not end it by the rules.
 */
export function loadRecord(text: string, options?: Partial<RuleOptions>): LoadedRecord {
  const rec = parseRecord(text);
  if (!rec.moves.length && !rec.tags.FEN && !rec.variant) throw new RecordError('No moves found in the record.');
  // [Setup "rows"]: Fanoron-telo with each side's stones starting on its back row (option teloStart).
  const setup = rec.tags.Setup?.trim().toLowerCase();
  const opts = withDefaults({ ...options, teloStart: setup === 'rows' ? 'rows' : 'empty' });
  const tries = rec.variant ? [rec.variant] : guessVariant(rec.moves);
  let game: Game | null = null;
  let variant: Variant = tries[0];
  let first: unknown = null;
  for (const v of tries) {
    try {
      game = play(v, rec, opts);
      variant = v;
      break;
    } catch (e) {
      first ??= e;
    }
  }
  if (!game) throw first;
  if (!game.result && rec.result !== '*') {
    const r: GameResult =
      rec.result === '1/2-1/2'
        ? { winner: 0, reason: 'agreement' }
        : { winner: rec.result === '1-0' ? WHITE : BLACK, reason: 'resignation' };
    game.finish(r);
  }
  return { game, tags: rec.tags, variant, result: rec.result };
}

/**
 * Split a file holding several records (as written by "Export all") into one text per game.
 * A game starts at a tag line that follows moves of the previous game.
 */
export function splitRecords(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let inBody = false;
  const flush = () => {
    const t = cur.join('\n').trim();
    if (t) out.push(t + '\n');
    cur = [];
    inBody = false;
  };
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trim();
    const isTag = /^\[\s*[A-Za-z0-9_]+\s+"/.test(t);
    if (isTag && inBody) flush();
    if (t && !isTag) inBody = true;
    cur.push(line);
  }
  flush();
  return out;
}
