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
export type Score =
  | { kind: 'cp'; n: number }
  /** `far`: a proven result whose length is not known (n is only a placeholder). */
  | { kind: 'win'; n: number; far?: true }
  | { kind: 'loss'; n: number; far?: true };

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
  /** Engine's best line (stored notation), its best move first. */
  pv?: string[];
  /** What the proof search proved here (Fanoron-dimy with endgame tables, Fanoron-tsivy endgames). */
  proof?: Proof;
}

export type Wdl = 'win' | 'draw' | 'loss';

/** Proven values, for the side to move. A move missing from `moves` is not proven either way. */
export interface Proof {
  /** Value of the position, when proven. */
  value: Wdl | null;
  /** Stored move -> proven value for the side playing it. */
  moves: Record<string, Wdl>;
  /** Plies to the end of the game with best play, when the endgame tables know it exactly (up to 6 stones). */
  distance?: number;
}

/** Parse the reply to "exact": "move b2 9A\tpath b2-c3A\tvalue draw" lines, then "exact draw". */
export function parseExact(reply: string): Proof | null {
  const end = /^exact (win|draw|loss|unknown)\s*$/m.exec(reply);
  if (!end) return null;
  const moves: Record<string, Wdl> = {};
  for (const line of reply.split('\n')) {
    const m = /^move ([^\t]+)\t.*\tvalue (win|draw|loss)/.exec(line);
    if (m) moves[m[1].trim()] = m[2] as Wdl;
  }
  const d = /^distance (\d+)\s*$/m.exec(reply);
  return { value: end[1] === 'unknown' ? null : (end[1] as Wdl), moves, ...(d ? { distance: Number(d[1]) } : {}) };
}

/** Parse the reply to "length": plies to the end of the game with best play, or null when unknown. */
export function parseLength(reply: string): number | null {
  const m = /^length (\d+)\s*$/m.exec(reply);
  return m ? Number(m[1]) : null;
}

/** Stored moves proven to lose, when at least one move is not proven to lose. */
export function provenLosing(p: Proof | undefined): string[] {
  if (!p || p.value === 'loss') return [];
  return Object.entries(p.moves).filter(([, v]) => v === 'loss').map(([m]) => m);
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
  /** Time for the proof search per position ("exact"); 0 or missing: none. */
  exactMs?: number;
  /** Time for the proof search in the first position scored (it stops early once proven). */
  exactFirstMs?: number;
  /**
   * Fanoron-dimy with endgame tables: every position is proven (the search goes on, with
   * more time each round, up to `proofCapMs`) and its score is the proven result only,
   * never a stone count. A position that is not proven in time has no score.
   */
  proofOnly?: boolean;
  /** Most time spent proving one position when `proofOnly` (default 20 s). */
  proofCapMs?: number;
  /** Time to measure the length of a proven win or loss the tables give no distance for (default 1.5 s). */
  lengthMs?: number;
}

/**
 * The score a proof gives, for the side to move: the proven result, never a stone count.
 * `plies` is the exact length of the game when the endgame tables know it (up to 6 stones);
 * elsewhere (7 stones and more are win/draw/loss only) the length is unknown.
 */
export function proofScore(value: Wdl | null, plies?: number): Score | null {
  if (!value) return null;
  if (value === 'draw') return { kind: 'cp', n: 0 };
  if (plies !== undefined && plies > 0) return { kind: value, n: plies };
  return { kind: value, n: 1, far: true };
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

/** Best line of the last "info" line of a "go" reply. */
export function pvOfReply(reply: string): string[] {
  const lines = reply.split('\n').filter((l) => l.startsWith('info '));
  const m = lines.length ? / pv (.*)$/.exec(lines[lines.length - 1]) : null;
  if (!m) return [];
  // Stored moves are "<point> <steps>" (two words), or "@<point>" for a drop.
  const w = m[1].trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) {
    if (w[i].startsWith('@')) out.push(w[i]);
    else if (i + 1 < w.length) out.push(`${w[i]} ${w[++i]}`);
  }
  return out;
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
    const ev: PositionEval = { ply, score: legal > 1 ? scoreOfReply(reply) : null, best: bestOfReply(reply), legal, pv: pvOfReply(reply) };
    if (req.proofOnly) {
      proveInto(cmd, req, ply, ev);
      // The winner is shown at once; the length follows when the search for it succeeds.
      onPosition(ev);
      if (ev.score && ev.score.kind !== 'cp' && ev.score.far) {
        const plies = parseLength(cmd(`length movetime ${req.lengthMs ?? 1500}`));
        if (plies) onPosition({ ...ev, score: { kind: ev.score.kind, n: plies } });
      }
      continue;
    }
    if (req.exactMs && legal > 1) {
      // More time for the first position: what it proves is kept for the positions after it.
      const ms = ply === (req.fromPly ?? 0) ? (req.exactFirstMs ?? req.exactMs * 4) : req.exactMs;
      const proof = parseExact(cmd(`exact movetime ${ms}`));
      if (proof && (proof.value || Object.keys(proof.moves).length)) ev.proof = proof;
    }
    onPosition(ev);
  }
}

/**
 * Proof-only analysis of one position (Fanoron-dimy): keep proving, with more time each
 * round (the engine keeps what it proved), until the value is known or the cap is spent.
 * Fills in the proof, the score (the proven result only) and the best move.
 */
function proveInto(cmd: (line: string) => string, req: AnalysisRequest, ply: number, ev: PositionEval): void {
  const first = ply === (req.fromPly ?? 0);
  let ms = first ? (req.exactFirstMs ?? (req.exactMs ?? 700) * 4) : (req.exactMs ?? 700);
  const cap = req.proofCapMs ?? 20000;
  let spent = 0;
  let proof: Proof | null = null;
  while (spent < cap) {
    ms = Math.min(ms, cap - spent);
    proof = parseExact(cmd(`exact movetime ${ms}`)) ?? proof;
    spent += ms;
    if (proof?.value) break;
    ms *= 2;
  }
  if (proof && (proof.value || Object.keys(proof.moves).length)) ev.proof = proof;
  // The engine's own score is a stone estimate here: it is replaced by the proven result.
  ev.score = proofScore(proof?.value ?? null, proof?.distance);
  if (proof?.value) {
    // A best move is one that keeps the proven value (the engine's choice first).
    if (!ev.best || proof.moves[ev.best] !== proof.value) ev.best = Object.entries(proof.moves).find(([, v]) => v === proof.value)?.[0] ?? ev.best;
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
  /** Proven value of the move for its player (proof search), when known. */
  proven?: Wdl;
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
  if (s.kind === 'win') return s.far ? { kind: 'loss', n: s.n, far: true } : { kind: 'loss', n: s.n + 1 };
  if (s.kind === 'loss') return s.far ? { kind: 'win', n: s.n, far: true } : { kind: 'win', n: s.n + 1 };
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
    // What the proof search proved overrides the estimate.
    const p = e.proof;
    const proven = p?.moves[mv];
    if (p && proven) {
      const bestProven = p.value ?? (Object.values(p.moves).includes('win') ? 'win' : null);
      if (proven === 'loss' && p.value !== 'loss') {
        judgement = 'blunder';
        return { ply: i, judgement, loss: Math.max(loss, bestValue), best, proven };
      }
      else if (proven === 'draw' && bestProven === 'win') judgement = 'missed-win';
      else if (proven === 'win' || proven === p.value) judgement = mv === best || judgement === 'best' ? 'best' : 'good';
      return { ply: i, judgement, loss, best, proven };
    }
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
export function scoreText(s: Score | null, turn: 1 | 2, exact: boolean, distance = true): string {
  if (!s) return '';
  const w = turn === 1 ? s : negate(s);
  if (w.kind === 'cp') {
    if (exact && w.n === 0) return '=';
    const v = w.n / 100;
    return v === 0 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
  }
  if (w.far) return w.kind === 'win' ? '1–0' : '0–1';
  const moves = distance ? Math.max(1, Math.ceil(w.n / 2)) : '';
  return w.kind === 'win' ? `#${moves}` : `−#${moves}`;
}

/** Sentence for the score: "White wins with best play in 3 moves", "Draw with best play", "White is ahead by 1.4 stones". */
export function scoreSentence(s: Score | null, turn: 1 | 2, exact: boolean, distance = true): string {
  if (!s) return '';
  const w = turn === 1 ? s : negate(s);
  if (w.kind !== 'cp') {
    const white = w.kind === 'win';
    const moves = Math.ceil(w.n / 2);
    if (!moves) return t(white ? 'White has won.' : 'Black has won.');
    if (!distance || w.far) return t(white ? 'White wins with best play.' : 'Black wins with best play.');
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
