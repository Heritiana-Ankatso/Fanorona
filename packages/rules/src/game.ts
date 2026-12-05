/**
 * A game with history: legal play, undo, repetition and end-of-game detection (spec section 8).
 */
import { applyMove, hasThreeInRow, isTeloRow, legalMoves, movesEqual, velaCannotLeaveCapture, type Move } from './moves.js';
import { toPointPath, toStored } from './notation.js';
import { countStones, other, parseFen, positionKey, startFen, toFen, type Color, type Position } from './position.js';
import { withDefaults, type RuleOptions, type Variant } from './options.js';

export type EndReason =
  | 'all-captured'
  | 'blockade'
  /** Fanoron-telo: each player made teloMoveLimit moves without a winner. */
  | 'move-limit'
  /** Vela phase 1: the vela side has steps, but none leaves the attacker a capture. */
  | 'vela'
  | 'three-in-a-row'
  | 'repetition'
  | 'no-capture-limit'
  | 'agreement'
  | 'resignation';

export interface GameResult {
  /** Winning colour, or 0 for a draw. */
  readonly winner: Color | 0;
  readonly reason: EndReason;
}

export interface PlayedMove {
  readonly move: Move;
  /** Direction notation, as stored in files. */
  readonly stored: string;
  /** Point path, as shown to people. */
  readonly pointPath: string;
  readonly before: Position;
  readonly after: Position;
  readonly captured: readonly number[];
  readonly path: readonly number[];
}

/** Result of a position on its own (no repetition, which needs the history). */
export function positionResult(pos: Position, opts: RuleOptions, moves = legalMoves(pos, opts)): GameResult | null {
  if (isTeloRow(pos, opts)) {
    if (hasThreeInRow(pos, other(pos.turn), opts)) return { winner: other(pos.turn), reason: 'three-in-a-row' };
    if (hasThreeInRow(pos, pos.turn, opts)) return { winner: pos.turn, reason: 'three-in-a-row' };
  } else {
    if (countStones(pos, pos.turn) === 0) return { winner: other(pos.turn), reason: 'all-captured' };
    if (countStones(pos, other(pos.turn)) === 0) return { winner: pos.turn, reason: 'all-captured' };
  }
  if (moves.length === 0) {
    if (velaCannotLeaveCapture(pos, opts)) return { winner: other(pos.turn), reason: 'vela' };
    const rule = isTeloRow(pos, opts) ? opts.teloBlockade : opts.blockade;
    const winner = rule === 'lose' ? other(pos.turn) : rule === 'win' ? pos.turn : 0;
    return { winner, reason: 'blockade' };
  }
  if (isTeloRow(pos, opts) && opts.teloMoveLimit > 0 && pos.moveNumber > opts.teloMoveLimit) {
    return { winner: 0, reason: 'move-limit' };
  }
  if (!isTeloRow(pos, opts) && opts.noCaptureLimit > 0 && pos.noCapture >= opts.noCaptureLimit) {
    return { winner: 0, reason: 'no-capture-limit' };
  }
  return null;
}

export interface GameSetup {
  variant?: Variant;
  /** Start from this position instead of the variant's start. */
  fen?: string;
  options?: Partial<RuleOptions>;
  /** Vela game: the colour of the vela side (the previous winner). The previous loser plays White, so this is normally BLACK. */
  vela?: Color;
}

export class Game {
  readonly options: RuleOptions;
  readonly start: Position;
  private played: PlayedMove[] = [];
  private keys: string[] = [];
  private ended: GameResult | null = null;

  constructor(setup: GameSetup = {}) {
    this.options = withDefaults(setup.options);
    const fen = setup.fen ?? startFen(setup.variant ?? 'tsivy', this.options);
    let pos = parseFen(fen);
    if (!setup.fen && this.options.openingSingleStep) pos = { ...pos, openingSingleStep: true };
    if (setup.vela) pos = { ...pos, vela: setup.vela };
    this.start = pos;
    this.keys.push(positionKey(pos));
  }

  get position(): Position {
    return this.played.length ? this.played[this.played.length - 1].after : this.start;
  }

  get history(): readonly PlayedMove[] {
    return this.played;
  }

  legalMoves(): Move[] {
    if (this.result) return [];
    return legalMoves(this.position, this.options);
  }

  /** Plays a legal move; throws if it is not legal. */
  play(move: Move): PlayedMove {
    const before = this.position;
    const legal = this.legalMoves();
    const m = legal.find((x) => movesEqual(x, move));
    if (!m) throw new Error(`Illegal move ${toStored(before, move)} in ${toFen(before)}`);
    const r = applyMove(before, m, this.options);
    const pm: PlayedMove = {
      move: m,
      stored: toStored(before, m),
      pointPath: toPointPath(before, m),
      before,
      after: r.position,
      captured: r.captured,
      path: r.path,
    };
    this.played.push(pm);
    this.keys.push(positionKey(r.position));
    return pm;
  }

  undo(): PlayedMove | undefined {
    this.ended = null;
    this.keys.pop();
    return this.played.pop();
  }

  /** End the game by agreement or resignation. */
  finish(result: GameResult): void {
    this.ended = result;
  }

  get result(): GameResult | null {
    if (this.ended) return this.ended;
    const pos = this.position;
    const r = positionResult(pos, this.options);
    if (r) return r;
    const rep = isTeloRow(pos, this.options) ? this.options.teloRepetitionDraw : this.options.repetitionDraw;
    if (rep > 0) {
      const key = this.keys[this.keys.length - 1];
      let n = 0;
      for (const k of this.keys) if (k === key) n++;
      if (n >= rep) return { winner: 0, reason: 'repetition' };
    }
    return null;
  }

  /** PGN-style record (spec section 11), moves in stored direction notation. */
  toRecord(tags: Record<string, string> = {}): string {
    const r = this.result;
    const res = !r ? '*' : r.winner === 0 ? '1/2-1/2' : r.winner === 1 ? '1-0' : '0-1';
    const all: Record<string, string> = {
      // Records name the 9 x 5 game "sivy" (Fanoron-tsivy); the code keeps the identifier 'tsivy'.
      Variant: this.start.variant === 'tsivy' ? 'sivy' : this.start.variant,
      Vela: this.start.vela ? 'yes' : 'no',
      ...(this.start.variant === 'telo' && this.options.teloStart === 'rows' ? { Setup: 'rows' } : {}),
      ...tags,
      Result: res,
    };
    const startFenText = toFen(this.start);
    if (startFenText !== startFen(this.start.variant, this.options)) all.FEN = startFenText;
    const head = Object.entries(all).map(([k, v]) => `[${k} "${v}"]`).join('\n');
    let body = '';
    this.played.forEach((pm, i) => {
      const white = pm.before.turn === 1;
      if (white) body += `${pm.before.moveNumber}. `;
      else if (i === 0) body += `${pm.before.moveNumber}... `;
      body += pm.stored + ' ';
    });
    return `${head}\n\n${body}${res}\n`;
  }
}
