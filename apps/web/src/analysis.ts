/**
 * Game analysis, as in chess apps: the engine scores every position of a game,
 * then each move is compared with the engine's best move and labelled.
 *
 * Scores are from the side to move. In Fanoron-telo (three in a row) the engine
 * answers from its solved table, so a score there is exact: win, draw or loss.
 * Pure code (no DOM, no worker) so it can be tested with the engine in Node.
 */
import { t, tn } from './i18n';

/** Engine score from the side to move: a material estimate in hundredths of a stone, or a forced result in plies. */
export type Score = { kind: 'cp'; n: number } | { kind: 'win'; n: number } | { kind: 'loss'; n: number };

export interface PositionEval {
  /** Plies played before this position. */
  ply: number;
  /** Score from the side to move; null when the engine gave none (only one legal move). */
  score: Score | null;
  /** Engine's best move in stored notation, or null at the end of the game. */
  best: string | null;
  /** Number of legal moves (0 at the end of the game). */
  legal: number;
  /** Game over by the rules here: winner 1 (White), 2 (Black) or 0 (draw). */
  over?: 0 | 1 | 2;
}

export interface AnalysisRequest {
  startFen: string;
  /** Moves in stored notation. */
  moves: string[];
  /** Rule options, sent to the engine with setoption. */
  options: Record<string, unknown>;
  /** Thinking time per position in Fanoron-tsivy and Fanoron-dimy. */
  movetimeMs: number;
  /** First position to score (earlier ones are already known). Default 0. */
  fromPly?: number;
}

export function parseScore(text: string): Score | null {
  const m = /score (cp|win|loss) (-?\d+)/.exec(text);
  if (!m) return null;
  return { kind: m[1] as Score['kind'], n: Number(m[2]) };
}

/** Score of the last "info" line of a "go" reply. */
export function scoreOfReply(reply: string): Score | null {
  const lines = reply.split('\n').filter((l) => l.startsWith('info '));
  return lines.length ? parseScore(lines[lines.length - 1]) : null;
}

export function bestOfReply(reply: string): string | null {
  const line = reply.split('\n').find((l) => l.startsWith('bestmove '));
  const m = line?.slice(9).trim();
  return !m || m === 'none' ? null : m;
}

/**
 * Score every position of a game with an engine that speaks FEP. `cmd` sends one
 * command and returns the reply. Calls `onPosition` as each position is done.
 */
export function analyse(
  cmd: (line: string) => string,
  req: AnalysisRequest,
  onPosition: (e: PositionEval) => void,
  telo: boolean,
): void {
  for (const [name, value] of Object.entries(req.options)) cmd(`setoption name ${name} value ${value}`);
  cmd('setoption name ownBook value false');
  for (let ply = req.fromPly ?? 0; ply <= req.moves.length; ply++) {
    const moves = ply ? ` moves ${req.moves.slice(0, ply).join(' ')}` : '';
    const err = cmd(`position fen ${req.startFen}${moves}`);
    if (err.includes('error')) throw new Error(err.trim());
    const status = cmd('status');
    if (!status.includes('ongoing')) {
      const w = /win (white|black)/i.exec(status);
      const over = w ? (w[1].toLowerCase() === 'white' ? 1 : 2) : 0;
      onPosition({ ply, score: null, best: null, legal: 0, over });
      continue;
    }
    const legal = Number(/legal (\d+)/.exec(cmd('legal'))?.[1] ?? 0);
    // Level 10 has no randomness; Fanoron-telo answers from the solved table.
    const reply = cmd(telo ? 'go level 10' : `go level 10 movetime ${req.movetimeMs}`);
    onPosition({ ply, score: legal > 1 ? scoreOfReply(reply) : null, best: bestOfReply(reply), legal });
  }
}

// ---------------------------------------------------------------- judging the moves

export type Judgement = 'best' | 'good' | 'only' | 'inaccuracy' | 'mistake' | 'blunder' | 'missed-win';

export interface MoveVerdict {
  /** Index of the move (ply) in the game: move i leads from position i to i + 1. */
  ply: number;
  judgement: Judgement;
  /** Drop in expected result for the mover, 0-1. */
  loss: number;
  /** Engine's best move in the position before, stored notation. */
  best: string | null;
}

/** Steepness of the curve from a material score to an expected result. 100 = one stone. */
const K = 0.004;

/** Expected result for the side to move, 0 (loss) to 1 (win). */
export function expected(s: Score): number {
  if (s.kind === 'win') return 1;
  if (s.kind === 'loss') return 0;
  return 1 / (1 + Math.exp(-K * s.n));
}

export function negate(s: Score): Score {
  if (s.kind === 'win') return { kind: 'loss', n: s.n + 1 };
  if (s.kind === 'loss') return { kind: 'win', n: s.n + 1 };
  return { kind: 'cp', n: -s.n };
}

/**
 * Fill the scores the engine did not give: game-over positions from their result,
 * positions with a single legal move from the position after it.
 * Returns scores from the side to move, one per position.
 */
export function completeScores(evals: readonly (PositionEval | undefined)[], turns: readonly (1 | 2)[]): (Score | null)[] {
  const out: (Score | null)[] = evals.map((e, i) => {
    if (!e) return null;
    if (e.over !== undefined) return e.over === 0 ? { kind: 'cp', n: 0 } : e.over === turns[i] ? { kind: 'win', n: 0 } : { kind: 'loss', n: 0 };
    return e.score;
  });
  for (let i = out.length - 2; i >= 0; i--) {
    if (!out[i] && evals[i] && out[i + 1]) out[i] = negate(out[i + 1]!);
  }
  return out;
}

type Outcome = 'win' | 'draw' | 'loss';
const outcomeOf = (s: Score, exact: boolean): Outcome | null =>
  s.kind === 'win' ? 'win' : s.kind === 'loss' ? 'loss' : exact && s.n === 0 ? 'draw' : null;

/**
 * Judge each move. `played[i]` is move i in stored notation. `exact` is true when
 * the scores are exact (Fanoron-telo from the solved table): then only a change
 * of the game's value counts.
 */
export function judge(
  evals: readonly (PositionEval | undefined)[],
  played: readonly string[],
  turns: readonly (1 | 2)[],
  exact: boolean,
): (MoveVerdict | null)[] {
  const scores = completeScores(evals, turns);
  return played.map((mv, i) => {
    const e = evals[i];
    const before = scores[i];
    const after = scores[i + 1];
    if (!e || !before || !after) return null;
    const best = e.best;
    if (e.legal === 1) return { ply: i, judgement: 'only', loss: 0, best };
    const bestValue = expected(before);
    const playedValue = 1 - expected(after);
    const loss = Math.max(0, bestValue - playedValue);
    const was = outcomeOf(before, exact);
    const now = outcomeOf(negate(after), exact);
    let judgement: Judgement;
    if (was === 'win' && now !== 'win') judgement = now === 'loss' ? 'blunder' : 'missed-win';
    else if (now === 'loss' && was !== 'loss') judgement = 'blunder';
    else if (exact) judgement = mv === best || was === now ? 'best' : 'good';
    else if (mv === best) judgement = 'best';
    else if (loss >= 0.15) judgement = 'blunder';
    else if (loss >= 0.1) judgement = 'mistake';
    else if (loss >= 0.05) judgement = 'inaccuracy';
    else judgement = loss < 0.01 ? 'best' : 'good';
    return { ply: i, judgement, loss, best };
  });
}

/** Accuracy of one side's moves, 0-100 (the curve lichess uses on win percentages). */
export function accuracy(verdicts: readonly (MoveVerdict | null)[], color: 1 | 2, turns: readonly (1 | 2)[]): number | null {
  const xs = verdicts.filter((v): v is MoveVerdict => !!v && v.judgement !== 'only' && turns[v.ply] === color);
  if (!xs.length) return null;
  const per = xs.map((v) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * v.loss * 100) - 3.1669)));
  return per.reduce((a, b) => a + b, 0) / per.length;
}

/** Score from White's side, for the bar and the graph: -1 (Black wins) to 1 (White wins). */
export function whiteBar(s: Score | null, turn: 1 | 2): number | null {
  if (!s) return null;
  const e = expected(s) * 2 - 1;
  return turn === 1 ? e : -e;
}

/** Short score text from White's side: "+1.4", "−0.6", "0.0", "#3" / "−#3" (forced win in 3 moves), "=" (exact draw). */
export function scoreText(s: Score | null, turn: 1 | 2, exact: boolean): string {
  if (!s) return '';
  const w = turn === 1 ? s : negate(s);
  if (w.kind === 'cp') {
    if (exact && w.n === 0) return '=';
    const v = w.n / 100;
    return v === 0 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
  }
  const moves = Math.max(1, Math.ceil(w.n / 2));
  return w.kind === 'win' ? `#${moves}` : `−#${moves}`;
}

/** Sentence for the score: "White wins with best play in 3 moves", "Draw with best play", "White is ahead by 1.4 stones". */
export function scoreSentence(s: Score | null, turn: 1 | 2, exact: boolean): string {
  if (!s) return '';
  const w = turn === 1 ? s : negate(s);
  if (w.kind !== 'cp') {
    const white = w.kind === 'win';
    const moves = Math.ceil(w.n / 2);
    if (!moves) return t(white ? 'White has won.' : 'Black has won.');
    return tn(moves, white ? 'White wins with best play, in {n} move.' : 'Black wins with best play, in {n} move.',
      white ? 'White wins with best play, in {n} moves.' : 'Black wins with best play, in {n} moves.');
  }
  if (exact) return t('Draw with best play.');
  const v = Math.abs(w.n / 100);
  if (v < 0.2) return t('About level.');
  return tn(v, w.n > 0 ? 'White is ahead by about {n} stone.' : 'Black is ahead by about {n} stone.',
    w.n > 0 ? 'White is ahead by about {n} stones.' : 'Black is ahead by about {n} stones.', { n: v.toFixed(1) });
}

export const JUDGEMENT_TEXT: Record<Judgement, { mark: string; name: string }> = {
  best: { mark: '★', name: 'Best move' },
  good: { mark: '', name: 'Good move' },
  only: { mark: '', name: 'Only move' },
  inaccuracy: { mark: '?!', name: 'Inaccuracy' },
  mistake: { mark: '?', name: 'Mistake' },
  blunder: { mark: '??', name: 'Blunder' },
  'missed-win': { mark: '?', name: 'Missed win' },
};
