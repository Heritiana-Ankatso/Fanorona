/**
 * Rule options. Each one maps to an open decision (D1–D8) in section 12 of the
 * project's rules specification. Defaults follow the spec's recommendations,
 * which Heritiana has not confirmed yet, so every one of them can be switched.
 * Names are shared with the Rust engine (engine/) so both read the same flags.
 */
export type Variant = 'telo' | 'dimy' | 'tsivy';

/** Outcome for a player who has stones but no legal move. */
export type BlockadeRule = 'lose' | 'draw' | 'win';

export interface RuleOptions {
  /**
   * D1. Extra restriction on the direction of steps inside a capture chain.
   * 'no-repeat': no two consecutive steps in the same direction (spec default).
   * 'alternate': as 'no-repeat', and steps must also alternate approach and withdrawal (bead.game).
   * No revisiting a point applies in both.
   */
  directionRule: 'no-repeat' | 'alternate';
  /** D2. Each player's first move of the game ends after its first capturing step. Default off. */
  openingSingleStep: boolean;
  /** D3. If true, a capture chain must continue while it can. Default false (stopping is optional). */
  compulsoryContinuation: boolean;
  /**
   * D4. Fanoron-tsivy and -dimy: a player with stones but no legal move 'lose's (default), the game is a 'draw',
   * or the blocked player 'win's (the player who made the last move loses). All three stay available (Heritiana, 2026-12-05).
   */
  blockade: BlockadeRule;
  /** D5. Draw when the same position with the same side to move occurs this many times. 0 = off. Default 3. */
  repetitionDraw: number;
  /** D5. Draw after this many plies in a row without a capture. 0 = off. Default 100 (50 moves each). */
  noCaptureLimit: number;
  /**
   * D6/D7. Vela (handicap) game. The previous loser always plays White and moves first.
   * 'no-capture' (Heritiana, 2026-12-04, default): the vela side (previous winner) may not capture
   * while it has more than the threshold's stones; otherwise both sides play normal rules.
   * 'smith' (Paul Smith's MindZine rules): while the vela side has more than the threshold, the attacker
   * must capture one stone with one step each move and the vela side only makes non-capturing steps.
   */
  velaStyle: 'no-capture' | 'smith';
  /** Vela side may not capture while it has more than this many stones, in Fanoron-tsivy. Default 7 (unconfirmed). */
  velaThresholdTsivy: number;
  /** The same for Fanoron-dimy. Default 5 (unconfirmed). */
  velaThresholdDimy: number;
  /** 'no-capture' style: the vela side must also leave the attacker a capture, or it loses. Default true (Heritiana, 2026-12-04). */
  velaMustLeaveCapture: boolean;
  /** 'smith' style only: if the attacker has no capture, 'vela-loses' (vela side must always leave one) or 'vela-ends'. */
  velaNoCapture: 'vela-loses' | 'vela-ends';
  /** D8. Fanoron-telo as three-in-a-row with 3 stones placed then moved ('row', default) or the 4-stone capture game ('capture'). */
  teloVariant: 'row' | 'capture';
  /** Fanoron-telo (three in a row): the first stone of the game may not go on b2. (Found by the engine when lines of placed stones still counted.) Default off. */
  teloNoCenterOpening: boolean;
  /** Fanoron-telo (three in a row): a line wins only when all three stones have moved since they were placed. Default on (decided 2026-12-04). */
  teloLineNeedsMoved: boolean;
  /** Fanoron-telo (three in a row): the same choice for a player who cannot move. Default 'lose'. */
  teloBlockade: BlockadeRule;
  /**
   * Fanoron-telo (three in a row): 'empty' (default) starts on an empty board and the stones are placed first;
   * 'rows' starts with each side's three stones on its own back row (White a1-b1-c1, Black a3-b3-c3) and
   * no placement (Heritiana, 2026-12-05). The untouched starting rows never count as a line.
   */
  teloStart: 'empty' | 'rows';
  /** Fanoron-telo (three in a row): draw when the same position occurs this many times. 0 = off. Default 3 (5 = fivefold). */
  teloRepetitionDraw: number;
  /** Fanoron-telo (three in a row): draw once each player has made this many moves, placements included. 0 = off. Default 30. */
  teloMoveLimit: number;
}

export const DEFAULT_OPTIONS: Readonly<RuleOptions> = Object.freeze({
  directionRule: 'no-repeat',
  openingSingleStep: false,
  compulsoryContinuation: false,
  blockade: 'lose',
  repetitionDraw: 3,
  noCaptureLimit: 100,
  velaStyle: 'no-capture',
  velaThresholdTsivy: 7,
  velaThresholdDimy: 5,
  velaMustLeaveCapture: true,
  velaNoCapture: 'vela-loses',
  teloVariant: 'row',
  teloNoCenterOpening: false,
  teloLineNeedsMoved: true,
  teloBlockade: 'lose',
  teloStart: 'empty',
  teloRepetitionDraw: 3,
  teloMoveLimit: 30,
});

/** Settings saved before 5 December 2026 used booleans: blockadeLoses / teloBlockadeLoses (false = draw). */
type LegacyOptions = { blockadeLoses?: boolean; teloBlockadeLoses?: boolean };

export function withDefaults(opts?: Partial<RuleOptions> & LegacyOptions): RuleOptions {
  const { blockadeLoses, teloBlockadeLoses, ...rest } = opts ?? {};
  const legacy: Partial<RuleOptions> = {};
  if (blockadeLoses !== undefined) legacy.blockade = blockadeLoses ? 'lose' : 'draw';
  if (teloBlockadeLoses !== undefined) legacy.teloBlockade = teloBlockadeLoses ? 'lose' : 'draw';
  return { ...DEFAULT_OPTIONS, ...legacy, ...rest };
}
