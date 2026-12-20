import './style.css';
import {
  applyMove, BLACK, countStones, DEFAULT_OPTIONS, Game, isTeloRow, loadRecord, mustCapture, splitRecords, other, parseFen, parseLegal,
  positionKey, RecordError, squareName, startFen, toFen, toStored, toPointPath, velaPhase1, velaThreshold, WHITE, withDefaults,
  type Color, type Dir, type GameResult, type Move, type PlayedMove, type Position, type RuleOptions, type Step, type Variant,
} from '@fanorona/rules';
import { LEVEL_NAMES, levelName } from './levels';
import { LANGS, lang, setLang, t, tn, translateDom, type Lang } from './i18n';
/** Same as t, for functions with a local variable named t. */
const tr = t;
import { cancelSearch, requestMove, startAnalysis, tablesChanged } from './engine-client';
import { patternOf, PATTERN_LESSON, PATTERN_TEXT, type Pattern } from './patterns';
import { downloadFullTables, hasFullTables, removeFullTables, removeObsoleteTables, TABLE_SETS, type TableGame } from './tables';
import {
  accuracy, completeScores, judge, JUDGEMENT_TEXT, provenLosing, scoreSentence, scoreText, whiteBar,
  type MoveVerdict, type PositionEval, type Score,
} from './analysis';
import { feedback, unlockAudio } from './feedback';
import { loadPrefs, savePrefs, applyTheme, ANIM_MS, type Prefs } from './prefs';
import { setupUpdates } from './update-ui';
import { Capacitor } from '@capacitor/core';
import { explorerGames, explorerLoaded, explorerRows, loadExplorer } from './explorer';
import {
  anonymousTags, clearHistory, deleteGame, loadHistory, newGameId, outcomeOf, recordVsComputer, upsertGame, type SavedGame,
} from './history';
import { flushShared, setShareChoice, shareBody, shareGame, shareState, sharingAvailable, shouldAskToShare } from './share';
import { intentLink, joinUrl, NetClient, NetError, targetFromAppLink, targetFromPage, type NetSetup, type NetState, type NetTarget } from './netgame';
import { canHost, inAndroidApp, LocalGame, type HostStatus } from './host';
import { qrSvg } from './qr';

// ---------------------------------------------------------------- settings and state

type Mode = 'local' | 'computer';

interface Settings {
  variant: Variant;
  mode: Mode;
  level: number;
  humanColor: Color;
  options: RuleOptions;
  flipped: boolean;
}

interface Saved {
  settings: Settings;
  vela: Color | 0;
  moves: string[];
  ended?: GameResult | null;
  /** Start position, when the game did not start from the usual one (imported records). */
  fen?: string;
  /** Player names from an imported record. */
  names?: Partial<Record<Color, string>>;
  /** Id of the game in the saved games, and when it started. */
  id?: string;
  started?: string;
  imported?: boolean;
}

const STORAGE_KEY = 'fanorona.v1';

const VARIANT_NAMES: Record<Variant, string> = {
  telo: 'Fanoron-telo',
  dimy: 'Fanoron-dimy',
  tsivy: 'Fanoron-tsivy',
};
const VARIANT_SIZES: Record<Variant, string> = { telo: '3 × 3', dimy: '5 × 5', tsivy: '9 × 5' };

let settings: Settings = {
  variant: 'tsivy',
  mode: 'computer',
  level: 3,
  humanColor: WHITE,
  options: withDefaults(),
  flipped: false,
};
let prefs: Prefs = loadPrefs();
let game = new Game({ variant: settings.variant, options: settings.options });
/** Move being built by a human: chosen stone and the steps taken so far. */
let partial: { from: number; steps: Step[] } | null = null;
/** Destination chosen where both approach and withdrawal capture; waiting for the choice. */
let pendingDir: Dir | null = null;
/** Position shown while the computer's move is animated step by step. */
let animPos: Position | null = null;
/** The stone step just played, slid into place on the next render; captured stones fade. */
let slide: { from: number; to: number; captured: number[]; color: Color; ms: number } | null = null;
/** Browsing the moves: number of plies shown (0 = start), or null for the live game. */
let viewPly: number | null = null;
let thinking = false;
let searchToken = 0;
let lastMove: PlayedMove | null = null;
let gameEndedManually: GameResult | null = null;
/** Keyboard cursor on the board. */
let kbdCell = -1;
/** Player names from an imported record (two-player mode). */
let names: Partial<Record<Color, string>> = {};
/** The current game's id in the saved games, when it started, and whether it was imported. */
let gameId = newGameId();
let gameStarted = new Date().toISOString();
let gameImported = false;

/** Engine analysis of the game: one entry per position, for the moves it was run on. */
interface AnalysisState {
  startFen: string;
  moves: string[];
  evals: (PositionEval | undefined)[];
  running: boolean;
  exact: boolean;
  error?: string;
  stop?: () => void;
}
let analysis: AnalysisState | null = null;
/** The analysis panel, eval bar and best-move arrow are shown. */
let showAnalysis = false;
/** The opening explorer is shown (remembered on the device). */
let showExplorer = localStorage.getItem('fanorona.explorer') === '1';

// ---------------------------------------------------------------- persistence

function save(): void {
  try {
    const data: Saved = {
      settings,
      vela: game.start.vela,
      moves: game.history.map((m) => m.stored),
      ended: gameEndedManually,
      names,
      id: gameId,
      started: gameStarted,
      imported: gameImported,
    };
    const fen = toFen(game.start);
    if (fen !== startFen(game.start.variant, settings.options)) data.fen = fen;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable: nothing to do */
  }
}

function load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Saved;
    settings = { ...settings, ...data.settings, options: withDefaults(data.settings.options) };
    game = gameFromSaved({ variant: settings.variant, options: settings.options, fen: data.fen, vela: data.vela, moves: data.moves, ended: data.ended });
    names = data.names ?? {};
    if (data.id) gameId = data.id;
    if (data.started) gameStarted = data.started;
    gameImported = !!data.imported;
    if (data.ended) gameEndedManually = data.ended;
  } catch {
    game = new Game({ variant: settings.variant, options: settings.options });
  }
}

/** Keeps the current game in the saved games (only games with at least one move). */
function archive(): void {
  if (!game.history.length) return;
  const fen = toFen(game.start);
  upsertGame({
    id: gameId,
    started: gameStarted,
    saved: new Date().toISOString(),
    variant: game.start.variant,
    mode: settings.mode,
    level: settings.level,
    humanColor: settings.humanColor,
    options: game.options,
    vela: game.start.vela,
    ...(fen !== startFen(game.start.variant, game.options) ? { fen } : {}),
    names,
    moves: game.history.map((m) => m.stored),
    result: game.result,
    ended: gameEndedManually,
    imported: gameImported || undefined,
  });
}

/** Rebuilds a saved game; stops at the first move that no longer replays. */
function gameFromSaved(g: { variant: Variant; options: RuleOptions; fen?: string; vela: Color | 0; moves: string[]; ended?: GameResult | null }): Game {
  const options = withDefaults(g.options);
  const out = g.fen
    ? new Game({ variant: g.variant, options, fen: g.fen })
    : new Game({ variant: g.variant, options, vela: g.vela || undefined });
  for (const t of g.moves) {
    const m = parseLegal(out.position, out.options, t);
    if (!m) break;
    out.play(m);
  }
  if (g.ended && !out.result) out.finish(g.ended);
  return out;
}

/** Starts a fresh entry in the saved games for the game now on the board. */
function freshId(imported = false): void {
  gameId = newGameId();
  gameStarted = new Date().toISOString();
  gameImported = imported;
}

// ---------------------------------------------------------------- helpers

const apply = (m: Move) => applyMove(game.position, m, game.options);
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const colorName = (c: Color) => (c === WHITE ? t('White') : t('Black'));
const isComputer = (c: Color) => settings.mode === 'computer' && c !== settings.humanColor;

/** Short name of the side: "You", "Computer", or the colour with two players. */
function who(c: Color): string {
  if (net) return c === net.color ? t('You') : t('Opponent');
  if (settings.mode === 'local') return names[c] || colorName(c);
  return c === settings.humanColor ? t('You') : t('Computer');
}

function humanToMove(): boolean {
  if (game.result || thinking || animPos) return false;
  if (net) return !!net.state?.setup && game.position.turn === net.color;
  return settings.mode === 'local' || game.position.turn === settings.humanColor;
}

function sameStart(m: Move, from: number, steps: readonly Step[]): m is Extract<Move, { type: 'move' }> {
  return (
    m.type === 'move' &&
    m.from === from &&
    m.steps.length >= steps.length &&
    steps.every((s, i) => m.steps[i].dir === s.dir && m.steps[i].cap === s.cap)
  );
}

function partialMove(): Move | null {
  return partial && partial.steps.length ? { type: 'move', from: partial.from, steps: partial.steps } : null;
}

/** Where the moving stone stands now during a partial move. */
function currentPoint(): number {
  if (!partial) return -1;
  let c = partial.from;
  for (const s of partial.steps) c = game.position.geo.next[c * 10 + s.dir];
  return c;
}

interface NextStep {
  dir: Dir;
  to: number;
  caps: ('A' | 'W' | null)[];
}

function nextSteps(): { steps: NextStep[]; canStop: boolean } {
  if (!partial) return { steps: [], canStop: false };
  const p = partial;
  const legal = game.legalMoves().filter((m) => sameStart(m, p.from, p.steps)) as Extract<Move, { type: 'move' }>[];
  const at = currentPoint();
  const map = new Map<Dir, NextStep>();
  let canStop = false;
  for (const m of legal) {
    if (m.steps.length === p.steps.length) {
      canStop = p.steps.length > 0;
      continue;
    }
    const s = m.steps[p.steps.length];
    const e = map.get(s.dir) ?? { dir: s.dir, to: game.position.geo.next[at * 10 + s.dir], caps: [] };
    if (!e.caps.includes(s.cap)) e.caps.push(s.cap);
    map.set(s.dir, e);
  }
  return { steps: [...map.values()], canStop };
}

function capturedIf(step: Step): number[] {
  if (!partial) return [];
  const before = partialMove() ? apply(partialMove()!).captured.length : 0;
  const after = apply({ type: 'move', from: partial.from, steps: [...partial.steps, step] }).captured;
  return after.slice(before);
}

/** Stones that can start a legal move. */
function movableStones(): Set<number> {
  const s = new Set<number>();
  for (const m of game.legalMoves()) if (m.type === 'move') s.add(m.from);
  return s;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- playing moves

/** Plays a move on the board; in a two-device game, sends this device's own moves. */
function commit(move: Move, remote = false): PlayedMove {
  const pm = game.play(move);
  partial = null;
  pendingDir = null;
  lastMove = pm;
  viewPly = null;
  save();
  if (net && !remote) {
    net.outbox = { ply: game.history.length - 1, stored: pm.stored };
    void flushOutbox();
  }
  return pm;
}

function addStep(step: Step): void {
  if (!partial) return;
  const taken = capturedIf(step);
  feedback(prefs, taken.length);
  const from = currentPoint();
  partial = { from: partial.from, steps: [...partial.steps, step] };
  slide = { from, to: currentPoint(), captured: taken, color: game.position.turn, ms: Math.min(200, ANIM_MS[prefs.anim] || 0) };
  pendingDir = null;
  const { steps, canStop } = nextSteps();
  if (steps.length === 0 && canStop) {
    commit(partialMove()!);
    afterMove();
    return;
  }
  render();
}

function endMove(): void {
  const m = partialMove();
  if (!m) return;
  if (!nextSteps().canStop) return;
  commit(m);
  afterMove();
}

function afterMove(): void {
  render();
  if (game.result) {
    archive();
    shareFinished();
    showResult();
    return;
  }
  maybeComputerMove();
}

// ---------------------------------------------------------------- sharing (opt-in)

/** Sends the finished game, anonymously, if the player agreed to share (share.ts). */
function shareFinished(): void {
  // In a two-device game the host's phone shares it, so the game is sent once.
  if (!game.result || gameImported || !game.history.length || net?.seat === 'guest') return;
  const g = loadHistory().find((x) => x.id === gameId);
  if (!g) return;
  void shareGame(gameId, shareBody(game.toRecord(anonymousTags(g)), game.options));
}

/** Asks once, after a few finished games of the player's own, whether to share games. */
function maybeAskToShare(): void {
  const own = loadHistory().filter((g) => g.result && !g.imported).length;
  if (shouldAskToShare(own)) ($('#share-dialog') as HTMLDialogElement).showModal();
}

async function maybeComputerMove(): Promise<void> {
  if (settings.mode !== 'computer' || game.result || game.position.turn === settings.humanColor) return;
  const token = ++searchToken;
  thinking = true;
  render();
  const started = performance.now();
  const keys = game.history.map((h) => positionKey(h.after));
  const res = await requestMove(
    toFen(game.start),
    game.history.map((h) => h.stored),
    toFen(game.position),
    game.options,
    settings.level,
    keys,
  );
  // Short pause so instant replies still read as a move.
  const pause = prefs.anim === 'off' ? 150 : 450;
  await wait(Math.max(0, pause - (performance.now() - started)));
  if (token !== searchToken) return;
  thinking = false;
  const move = res && parseLegal(game.position, game.options, res.move);
  if (!move) {
    render();
    return;
  }
  if (move.type === 'drop' || prefs.anim === 'off') feedback(prefs, apply(move).captured.length);
  else await animate(move);
  if (token !== searchToken) return;
  commit(move);
  afterMove();
}

async function animate(move: Move): Promise<void> {
  if (move.type !== 'move' || move.steps.length < 1) return;
  const ms = ANIM_MS[prefs.anim];
  let before = 0;
  for (let k = 1; k <= move.steps.length; k++) {
    const r = apply({ type: 'move', from: move.from, steps: move.steps.slice(0, k) });
    animPos = r.position;
    slide = { from: r.path[k - 1], to: r.path[k], captured: r.captured.slice(before), color: game.position.turn, ms: Math.round(ms * 0.6) };
    feedback(prefs, r.captured.length - before);
    before = r.captured.length;
    render();
    await wait(ms);
  }
  animPos = null;
}

// ---------------------------------------------------------------- board clicks

function onPointClick(cell: number): void {
  unlockAudio(prefs);
  kbdCell = cell;
  if (viewPly !== null) {
    viewPly = null;
    render();
    return;
  }
  if (!humanToMove()) return;
  const pos = game.position;
  const legal = game.legalMoves();

  // Telo placement.
  if (legal.some((m) => m.type === 'drop')) {
    const m = legal.find((x) => x.type === 'drop' && x.to === cell);
    if (m) {
      feedback(prefs, 0);
      commit(m);
      afterMove();
    } else if (pos.board[cell]) toast(t('Place your stone on an empty point.'));
    else toast(t('The first stone may not go on the centre point.'));
    return;
  }

  const inChain = !!partial && partial.steps.length > 0;

  if (pendingDir !== null) {
    // Tap one of the highlighted stones to choose approach or withdrawal.
    for (const cap of ['A', 'W'] as const) {
      if (capturedIf({ dir: pendingDir, cap }).includes(cell)) {
        addStep({ dir: pendingDir, cap });
        return;
      }
    }
    pendingDir = null;
  }

  if (partial) {
    if (inChain && cell === currentPoint()) {
      endMove();
      return;
    }
    const n = nextSteps().steps.find((s) => s.to === cell);
    if (n) {
      if (n.caps.length === 1) addStep({ dir: n.dir, cap: n.caps[0] });
      else {
        pendingDir = n.dir;
        render();
      }
      return;
    }
    if (inChain) {
      if (!pos.board[cell]) toast(t(nextSteps().canStop ? 'This stone cannot capture that way. Keep capturing or end your move.' : 'This stone cannot capture that way.'));
      render();
      return;
    }
    if (cell === partial.from) {
      partial = null;
      render();
      return;
    }
  }

  if (pos.board[cell] === pos.turn && movableStones().has(cell)) {
    partial = { from: cell, steps: [] };
    pendingDir = null;
  } else {
    if (pos.board[cell] === pos.turn) {
      toast(t(mustCapture(pos, game.options) ? 'A capture is available, and this stone cannot capture.' : 'This stone cannot move.'));
    } else if (partial && !pos.board[cell]) {
      toast(t(mustCapture(pos, game.options) ? 'You must capture, and that step does not.' : 'The stone cannot go there.'));
    }
    partial = null;
  }
  render();
}

// ---------------------------------------------------------------- rendering

const S = 100;
const PAD = 86;
let staticKey = '';

function render(): void {
  renderBoard();
  renderPlayers();
  renderPanel();
  renderAnalysis();
  renderExplorer();
  ensureAnalysis();
}

function geometryOf(pos: Position) {
  const { width: w, height: h } = pos.geo;
  const flip = settings.flipped;
  const xy = (c: number): [number, number] => {
    const f = c % w;
    const r = (c - f) / w;
    return [PAD + (flip ? w - 1 - f : f) * S, PAD + (flip ? r : h - 1 - r) * S];
  };
  return { w, h, xy, W: (w - 1) * S + PAD * 2, H: (h - 1) * S + PAD * 2 };
}

/** Deterministic pseudo-random numbers, so the wood grain stays the same between renders. */
function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

function boardStatic(pos: Position): string {
  const { w, h, xy, W, H } = geometryOf(pos);
  const next = pos.geo.next;
  const p: string[] = [];
  p.push(`<defs>
    <linearGradient id="g-wood" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" style="stop-color:var(--board-1)"/><stop offset="1" style="stop-color:var(--board-2)"/></linearGradient>
    <radialGradient id="g-white" cx=".38" cy=".32" r=".75">
      <stop offset="0" style="stop-color:var(--stone-w1)"/><stop offset=".55" style="stop-color:var(--stone-w2)"/><stop offset="1" style="stop-color:var(--stone-w3)"/></radialGradient>
    <radialGradient id="g-black" cx=".38" cy=".3" r=".8">
      <stop offset="0" style="stop-color:var(--stone-b1)"/><stop offset=".5" style="stop-color:var(--stone-b2)"/><stop offset="1" style="stop-color:var(--stone-b3)"/></radialGradient>
    <radialGradient id="g-shadow"><stop offset=".55" stop-color="#000" stop-opacity=".38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <clipPath id="clip-wood"><rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="18"/></clipPath>
  </defs>`);
  p.push(`<rect class="frame" x="2" y="2" width="${W - 4}" height="${H - 4}" rx="26"/>`);
  p.push(`<rect class="wood" x="12" y="12" width="${W - 24}" height="${H - 24}" rx="18" fill="url(#g-wood)"/>`);
  // Wood grain: gentle wavy lines along the board.
  const rand = rng(w * 31 + h);
  let grain = '';
  for (let y = 18; y < H - 12; y += 9 + rand() * 12) {
    const a = (rand() - 0.5) * 14;
    const b = (rand() - 0.5) * 14;
    grain += `M0 ${y.toFixed(1)}C${(W * 0.3).toFixed(0)} ${(y + a).toFixed(1)} ${(W * 0.6).toFixed(0)} ${(y + b).toFixed(1)} ${W} ${(y + a / 2).toFixed(1)}`;
  }
  p.push(`<path class="grain" clip-path="url(#clip-wood)" d="${grain}"/>`);
  let lines = '';
  for (let c = 0; c < pos.geo.size; c++) {
    for (const d of [6, 8, 9, 7] as Dir[]) {
      const n = next[c * 10 + d];
      if (n < 0) continue;
      const [x1, y1] = xy(c);
      const [x2, y2] = xy(n);
      lines += `M${x1} ${y1}L${x2} ${y2}`;
    }
  }
  p.push(`<path class="lines-hi" d="${lines}"/><path class="lines" d="${lines}"/>`);
  for (let c = 0; c < pos.geo.size; c++) {
    const [x, y] = xy(c);
    p.push(`<circle class="node" cx="${x}" cy="${y}" r="6"/>`);
  }
  for (let f = 0; f < w; f++) {
    const [x] = xy(f);
    p.push(`<text class="coord" x="${x}" y="${H - 26}">${String.fromCharCode(97 + f)}</text>`);
  }
  for (let r = 0; r < h; r++) {
    const [, y] = xy(r * w);
    p.push(`<text class="coord" x="${PAD - 52}" y="${y + 7}">${r + 1}</text>`);
  }
  return p.join('');
}

/** Stone radius for the board: smaller stones on the small boards, which are drawn larger. */
function stoneR(pos: Position): number {
  return pos.variant === 'telo' ? 19 : pos.variant === 'dimy' ? 26 : 29;
}

function stoneSvg(x: number, y: number, color: number, r: number, lifted = false, extra = ''): string {
  const cls = color === WHITE ? 'white' : 'black';
  const dy = lifted ? -r * 0.18 : 0;
  return (
    `<ellipse class="shadow" cx="${x + 2}" cy="${y + r * (lifted ? 0.34 : 0.17)}" rx="${r * (lifted ? 1.24 : 1.12)}" ry="${r * (lifted ? 1.18 : 1.06)}"/>` +
    `<circle class="stone ${cls}" cx="${x}" cy="${y + dy}" r="${r}"/>` +
    extra
  );
}

/** The position on screen: an earlier one while browsing the moves, the computer's move as it is shown, or the move being built. */
function shownPosition(): Position {
  if (viewPly !== null) return viewPly === 0 ? game.start : game.history[viewPly - 1].after;
  return animPos ?? (partialMove() ? apply(partialMove()!).position : game.position);
}

function renderBoard(): void {
  const pos = shownPosition();
  const viewing = viewPly !== null;
  const { W, H, xy } = geometryOf(pos);
  const R = stoneR(pos);
  const svg = $('#board') as unknown as SVGSVGElement;
  const key = `${pos.variant}|${pos.geo.width}x${pos.geo.height}|${settings.flipped}`;
  if (key !== staticKey) {
    staticKey = key;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = `<g class="static">${boardStatic(pos)}</g><g class="dyn"></g>`;
  }
  svg.classList.toggle('no-coords', !prefs.coords);
  svg.classList.toggle('viewing', viewing);
  const parts: string[] = [];
  const human = !viewing && humanToMove();
  const hints = prefs.hints;
  const ghostColor = (mover: Color) => (mover === WHITE ? 'black' : 'white');

  // Last move: start and end points, path and the stones it took.
  const last = viewing ? (viewPly ? game.history[viewPly - 1] : null) : !partial && !animPos ? lastMove : null;
  if (prefs.lastMove && last && (viewing || last === game.history[game.history.length - 1])) {
    const path = last.path;
    for (const c of [path[0], path[path.length - 1]]) {
      const [x, y] = xy(c);
      parts.push(`<circle class="last-sq" cx="${x}" cy="${y}" r="${R * 1.3}"/>`);
    }
    if (path.length > 1) parts.push(`<polyline class="last-path" points="${path.map((c) => xy(c).join(',')).join(' ')}"/>`);
    for (const c of last.captured) {
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost ${ghostColor(last.before.turn)}" cx="${x}" cy="${y}" r="${R * 0.85}"/>`);
    }
  }
  if (!viewing && partial && partial.steps.length) {
    const p = apply(partialMove()!);
    parts.push(`<polyline class="chain-path" points="${p.path.map((c) => xy(c).join(',')).join(' ')}"/>`);
    for (const c of p.captured) {
      if (slide?.captured.includes(c)) continue;
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost ${ghostColor(game.position.turn)}" cx="${x}" cy="${y}" r="${R * 0.85}"/>`);
    }
  }
  // Stones taken by the step just played fade out.
  if (!viewing && slide) {
    for (const c of slide.captured) {
      const [x, y] = xy(c);
      parts.push(`<circle class="stone fading ${ghostColor(slide.color)}" cx="${x}" cy="${y}" r="${R}"/>`);
    }
  }

  // Highlights for the human's move.
  const movable = hints && human && !partial && mustCapture(game.position, game.options) ? movableStones() : new Set<number>();
  const ns = human ? nextSteps() : { steps: [], canStop: false };
  const aLine = !viewing && pendingDir !== null ? capturedIf({ dir: pendingDir, cap: 'A' }) : [];
  const wLine = !viewing && pendingDir !== null ? capturedIf({ dir: pendingDir, cap: 'W' }) : [];
  const sel = !viewing && partial ? currentPoint() : -1;
  const ring = (cls: string, x: number, y: number) => `<circle class="ring ${cls}" cx="${x}" cy="${y}" r="${R + 6}"/>`;
  const fresh = (c: number, v: number, x: number, y: number) =>
    isFresh(pos, c) ? `<circle class="fresh ${v === WHITE ? 'white' : 'black'}" cx="${x}" cy="${y}" r="${R * 0.42}"/>` : '';
  const sliding = !viewing && slide ? slide.to : -1;

  // Stones; the selected one is drawn last, lifted.
  for (let c = 0; c < pos.board.length; c++) {
    const v = pos.board[c];
    if (!v || c === sel) continue;
    const [x, y] = xy(c);
    const s = stoneSvg(x, y, v, R, false, fresh(c, v, x, y));
    parts.push(c === sliding ? `<g class="mover">${s}</g>` : s);
    if (movable.has(c)) parts.push(ring('movable', x, y));
    if (aLine.includes(c)) parts.push(ring('target-a', x, y));
    if (wLine.includes(c)) parts.push(ring('target-w', x, y));
  }
  if (sel >= 0 && pos.board[sel]) {
    const [x, y] = xy(sel);
    const s = stoneSvg(x, y, pos.board[sel], R, true, fresh(sel, pos.board[sel], x, y - R * 0.18) + ring('select', x, y - R * 0.18));
    parts.push(sel === sliding ? `<g class="mover">${s}</g>` : s);
  }

  // Destinations (legal-move hints). The approach/withdrawal choice is always shown.
  if (human) {
    for (const s of ns.steps) {
      if (!hints && pendingDir !== s.dir) continue;
      const [x, y] = xy(s.to);
      const capture = s.caps.some((c) => c);
      if (pendingDir === s.dir) parts.push(`<circle class="dest chosen" cx="${x}" cy="${y}" r="${R * 0.9}"/>`);
      else parts.push(`<circle class="dest ${capture ? 'capture' : ''}" cx="${x}" cy="${y}" r="${capture ? R * 0.85 : R * 0.42}"/>`);
    }
    if (hints && game.legalMoves().some((m) => m.type === 'drop')) {
      for (const m of game.legalMoves()) {
        if (m.type !== 'drop') continue;
        const [x, y] = xy(m.to);
        parts.push(`<circle class="dest" cx="${x}" cy="${y}" r="${R * 0.42}"/>`);
      }
    }
  }

  // Analysis on: a cross on stones and steps whose every move is proven to lose.
  const lose = human ? provenLosingNow() : null;
  if (lose) {
    const legal = game.legalMoves();
    const allLose = (ms: Move[]) => ms.length > 0 && ms.every((m) => lose.has(toStored(game.position, m)));
    const cross = (c: number, big: boolean) => {
      const [x, y] = xy(c);
      const d = R * (big ? 0.62 : 0.3);
      const cx = big ? x : x + R * 0.62;
      const cy = big ? y : y - R * 0.62;
      return `<g class="losing-mark"><title>${t('Loses with best play')}</title><circle cx="${cx}" cy="${cy}" r="${d * 1.25}"/><path d="M${cx - d * 0.6} ${cy - d * 0.6}L${cx + d * 0.6} ${cy + d * 0.6}M${cx + d * 0.6} ${cy - d * 0.6}L${cx - d * 0.6} ${cy + d * 0.6}"/></g>`;
    };
    if (!partial) {
      const from = new Set(legal.flatMap((m) => (m.type === 'move' ? [m.from] : [])));
      for (const c of from) if (allLose(legal.filter((m) => m.type === 'move' && m.from === c))) parts.push(cross(c, false));
      for (const m of legal) if (m.type === 'drop' && lose.has(toStored(game.position, m))) parts.push(cross(m.to, true));
    } else {
      for (const st of ns.steps) {
        const ms = legal.filter((m) => sameStart(m, partial!.from, partial!.steps) && m.steps.length > partial!.steps.length && m.steps[partial!.steps.length].dir === st.dir);
        if (allLose(ms)) parts.push(cross(st.to, false));
      }
    }
  }

  // Engine's best move (analysis on).
  const bp = bestPath(pos);
  if (bp) {
    if (bp.length > 1) parts.push(`<polyline class="best-path" points="${bp.map((c) => xy(c).join(',')).join(' ')}"/>`);
    const [x, y] = xy(bp[bp.length - 1]);
    parts.push(`<circle class="best-end" cx="${x}" cy="${y}" r="${R * 0.55}"><title>${t("Engine's best move")}</title></circle>`);
  }

  // Keyboard cursor.
  if (kbdCell >= 0 && kbdCell < pos.geo.size) {
    const [x, y] = xy(kbdCell);
    parts.push(`<rect class="kbd" x="${x - 46}" y="${y - 46}" width="92" height="92" rx="20"/>`);
  }

  // Hit targets (the pointer cursor; clicks are resolved from coordinates).
  for (let c = 0; c < pos.geo.size; c++) {
    const [x, y] = xy(c);
    parts.push(`<circle class="hit" data-cell="${c}" cx="${x}" cy="${y}" r="48"/>`);
  }

  const dyn = svg.querySelector('.dyn') as SVGGElement;
  dyn.innerHTML = parts.join('');
  ($('.play') as HTMLElement).dataset.variant = pos.variant;

  // Slide the stone that just moved from where it was.
  if (!viewing && slide) {
    const g = dyn.querySelector<SVGGElement>('.mover');
    if (g && slide.from >= 0 && !reducedMotion()) {
      const [x0, y0] = xy(slide.from);
      const [x1, y1] = xy(slide.to);
      g.animate([{ transform: `translate(${x0 - x1}px, ${y0 - y1}px)` }, { transform: 'translate(0, 0)' }], {
        duration: slide.ms,
        easing: 'cubic-bezier(.3,.7,.3,1)',
      });
    }
    slide = null;
  }
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fanoron-telo: a stone that has not moved since it was placed (it does not count for three in a row yet). */
function isFresh(pos: Position, c: number): boolean {
  return pos.variant === 'telo' && game.options.teloLineNeedsMoved && c < 31 && (pos.unmoved & (1 << c)) !== 0;
}

function pointLabel(c: number): string {
  const pos = game.position;
  const v = pos.board[c];
  let s = squareName(pos.geo, c) + ', ' + (v ? t(v === WHITE ? (isFresh(pos, c) ? 'white stone not yet moved' : 'white stone') : isFresh(pos, c) ? 'black stone not yet moved' : 'black stone') : t('empty'));
  if (partial && c === currentPoint()) s += ', ' + t('selected');
  else if (humanToMove() && prefs.hints && nextSteps().steps.some((n) => n.to === c)) s += ', ' + t('possible move');
  return s;
}

function renderPlayers(): void {
  const bottom: Color = settings.flipped ? BLACK : WHITE;
  renderPlayer($('#player-bottom'), bottom);
  renderPlayer($('#player-top'), other(bottom));
}

function renderPlayer(el: HTMLElement, c: Color): void {
  const pos = viewPly !== null ? shownPosition() : game.position;
  const r = game.result;
  const active = !r && viewPly === null && pos.turn === c;
  const meta: string[] = [];
  if (isComputer(c)) meta.push(`${t('Level {n}', { n: settings.level })} · ${t(levelName(settings.level))}`);
  if (settings.mode === 'local' && !net) meta.push(names[c] ? colorName(c) : c === WHITE ? t('Player 1 · moves first') : t('Player 2'));
  else meta.push(colorName(c));
  if (game.start.vela === c) meta.push(t('gives the vela'));
  let turn = '';
  if (r && r.winner === c) turn = t('Winner');
  else if (active) turn = (thinking || animPos) && isComputer(c) ? t('Thinking') + ' <span class="dots"><i></i><i></i><i></i></span>' : t('To move');
  const stones = countStones(pos, c);
  const took = countStones(game.start, other(c)) - countStones(pos, other(c));
  const telo = isTeloRow(pos, game.options);
  const count = telo ? `${stones}<small>${t('of 3')}</small>` : `${stones}<small>${tn(stones, 'stone', 'stones')}</small>`;
  const tray = !telo && took
    ? `<span class="tray" title="${t('Took {n}', { n: took })}">${`<i class="disc ${c === WHITE ? 'black' : 'white'}"></i>`.repeat(Math.min(took, 12))}${took > 12 ? `<b>+${took - 12}</b>` : ''}</span>`
    : '';
  el.classList.toggle('active', active || (!!r && r.winner === c));
  el.innerHTML =
    `<span class="disc ${c === WHITE ? 'white' : 'black'}"></span>` +
    `<span class="who"><span class="name">${who(c)}${tray}</span><span class="meta">${meta.join(' · ')}</span></span>` +
    `<span class="turn">${turn}</span>` +
    `<span class="count" aria-label="${tn(stones, '{n} stone', '{n} stones')}">${count}</span>`;
  (el.querySelector('.turn') as HTMLElement).style.display = turn ? 'inline-flex' : 'none';
}

function statusText(): string {
  const r = game.result;
  if (r) return resultText(r);
  const pos = game.position;
  const name = who(pos.turn);
  if (net) {
    if (net.link === false) return t('Connection lost. Trying again…');
    if (!net.state?.setup) return t('Connecting to the other phone…');
    if (net.seat === 'host' && !net.state.guest) return t('Waiting for the other player to join.');
    if (net.state.offer && net.state.offer !== net.color && !partial) return t('The other player offers a draw. Tap Draw to accept.');
  }
  if (thinking || animPos) return settings.mode === 'computer' ? t('The computer is thinking…') : '';
  if (pendingDir !== null) return t('Both captures are possible. Choose one:');
  if (partial && partial.steps.length) {
    const { steps, canStop } = nextSteps();
    if (steps.length && canStop) return t('Keep capturing, or end your move.');
    if (steps.length) return t('Keep capturing with this stone.');
  }
  const legal = game.legalMoves();
  if (legal.some((m) => m.type === 'drop')) {
    const left = 3 - countStones(pos, pos.turn);
    return name === t('You') ? t('Place a stone ({n} left).', { n: left }) : t('{name}: place a stone ({n} left).', { name, n: left });
  }
  if (isTeloRow(pos, game.options) && game.options.teloLineNeedsMoved && pos.unmoved && game.history.length <= 8) {
    return (name === t('You') ? t('Your move.') : t('{name} to move.', { name })) + ' ' + t('A line counts once all three stones have moved.');
  }
  if (velaPhase1(pos, game.options)) {
    const n = velaThreshold(pos, game.options);
    if (game.options.velaStyle === 'smith') {
      return t(pos.turn === pos.vela ? 'Vela: no capturing, and leave the opponent a capture.' : 'Vela: one stone per capture.');
    }
    if (pos.turn === pos.vela) {
      const leave = game.options.velaMustLeaveCapture ? ' ' + t('Leave the opponent a capture.') : '';
      return t('Vela: no capturing until down to {n} stones.', { n }) + leave;
    }
  }
  const must = mustCapture(pos, game.options);
  if (name === t('You')) return t(must ? 'Your move. You must capture.' : 'Your move.');
  return t(must ? '{name} to move, and must capture.' : '{name} to move.', { name });
}

const REASONS: Record<GameResult['reason'], string> = {
  'all-captured': 'by capturing every enemy stone',
  blockade: 'by blockade: one side cannot move',
  vela: 'in the vela game: the vela side could not leave a capture',
  'move-limit': 'after the move limit',
  'three-in-a-row': 'with three in a row',
  repetition: 'by repetition',
  'no-capture-limit': 'after 50 moves each without a capture',
  agreement: 'by agreement',
  resignation: 'by resignation',
};

function resultHeadline(r: GameResult): string {
  if (r.winner === 0) return t('Draw');
  if (net) return r.winner === net.color ? t('You win!') : t('{name} wins', { name: t('Opponent') });
  if (settings.mode === 'computer') return r.winner === settings.humanColor ? t('You win!') : t('The computer wins');
  return t('{name} wins', { name: colorName(r.winner) });
}

function resultText(r: GameResult): string {
  if (r.winner === 0) return t('Draw {how}.', { how: t(REASONS[r.reason]) });
  if (net) {
    return r.winner === net.color ? t('You win {how}.', { how: t(REASONS[r.reason]) }) : t('{name} wins {how}.', { name: t('Opponent'), how: t(REASONS[r.reason]) });
  }
  if (settings.mode === 'computer') {
    return t(r.winner === settings.humanColor ? 'You win {how}.' : 'The computer wins {how}.', { how: t(REASONS[r.reason]) });
  }
  return t('{name} wins {how}.', { name: colorName(r.winner), how: t(REASONS[r.reason]) });
}

function renderPanel(): void {
  $('#game-title').textContent = `${VARIANT_NAMES[game.start.variant]}${game.start.vela ? ' · vela' : ''}`;
  const opp = net ? t('two devices') : settings.mode === 'computer' ? t('vs computer, level {n}', { n: settings.level }) : t('two players');
  $('#game-sub').textContent = `${VARIANT_SIZES[game.start.variant]} · ${opp}`;
  const status = $('#status');
  const n = game.history.length;
  status.textContent = viewPly !== null ? (viewPly ? t('Looking at move {i} of {n}.', { i: viewPly, n }) : t('Looking at the start.')) : statusText();
  ($('#btn-live') as HTMLButtonElement).hidden = viewPly === null;
  const mine = net ? net.color : settings.mode === 'computer' ? settings.humanColor : 0;
  status.classList.toggle('win', !!game.result && !!mine && game.result.winner === mine);

  const human = humanToMove();
  const { canStop } = human ? nextSteps() : { canStop: false };
  const choose = $('#choose');
  choose.hidden = pendingDir === null;
  if (pendingDir !== null) {
    const n = (k: 'A' | 'W') => capturedIf({ dir: pendingDir!, cap: k }).length;
    $('#btn-approach').textContent = t('Approach (takes {n})', { n: n('A') });
    $('#btn-withdraw').textContent = t('Withdrawal (takes {n})', { n: n('W') });
  }
  ($('#btn-end') as HTMLButtonElement).hidden = !(partial && partial.steps.length && canStop);
  const stepBack = !!(partial && partial.steps.length);
  // Moves can't be taken back in a two-device game; a step of a move being made can.
  ($('#btn-undo') as HTMLButtonElement).disabled = net ? !stepBack : !game.history.length && !stepBack;
  const over = !!game.result;
  ($('#btn-resign') as HTMLButtonElement).disabled = over;
  ($('#btn-draw') as HTMLButtonElement).disabled = over;

  // Move list in point path notation, numbered as in the spec's records.
  const list = $('#moves');
  const verdicts = showAnalysis ? analysisView()?.verdicts ?? [] : [];
  const rows: string[] = [];
  let row = '';
  game.history.forEach((pm, i) => {
    const white = pm.before.turn === WHITE;
    if (white || i === 0) {
      if (row) rows.push(row + '</li>');
      row = `<li><span class="num">${pm.before.moveNumber}.</span>`;
      if (!white) row += '<span class="mv">…</span>';
    }
    const current = viewPly === null ? i === n - 1 : i === viewPly - 1;
    const v = verdicts[i];
    const mark = v && v.judgement !== 'best' ? JUDGEMENT_TEXT[v.judgement].mark : '';
    const tags = `${pm.captured.length ? ` <small>×${pm.captured.length}</small>` : ''}${mark ? `<i class="j-${v!.judgement}">${mark}</i>` : ''}`;
    const title = `${t('Stored as {m}', { m: pm.stored })}${v ? ` · ${t(JUDGEMENT_TEXT[v.judgement].name)}` : ''}`;
    row += `<button type="button" class="mv${current ? ' last' : ''}" data-ply="${i + 1}" title="${title}"${current ? ' aria-current="step"' : ''}>${pm.pointPath}${tags}</button>`;
  });
  if (row) rows.push(row + '</li>');
  list.innerHTML = rows.join('') || `<li class="empty">${t('No moves yet. White moves first.')}</li>`;
  const cur = list.querySelector<HTMLElement>('.mv.last');
  if (cur && viewPly !== null) {
    // Scroll the list only (scrollIntoView would also scroll the page).
    list.scrollTop = cur.offsetTop - list.clientHeight / 2;
    list.scrollLeft = cur.offsetLeft - list.clientWidth / 2;
  }
  else {
    list.scrollTop = list.scrollHeight;
    list.scrollLeft = list.scrollWidth;
  }
  const at = viewPly ?? n;
  ($('#nav-first') as HTMLButtonElement).disabled = at === 0;
  ($('#nav-prev') as HTMLButtonElement).disabled = at === 0;
  ($('#nav-next') as HTMLButtonElement).disabled = at === n;
  ($('#nav-last') as HTMLButtonElement).disabled = at === n;
}


// ---------------------------------------------------------------- analysis

/** Side to move in each position of the game: turns[i] is the side to move after i plies. */
function turns(): (1 | 2)[] {
  return [game.start.turn, ...game.history.map((h) => h.after.turn)] as (1 | 2)[];
}

/** Number of positions (from the start) the analysis still describes: the moves must match the game's. */
function analysedSpan(): number {
  if (!analysis || analysis.startFen !== toFen(game.start)) return 0;
  const moves = game.history;
  let k = 0;
  while (k < moves.length && k < analysis.moves.length && analysis.moves[k] === moves[k].stored) k++;
  return k + 1;
}

interface AnalysisView {
  evals: (PositionEval | undefined)[];
  scores: (Score | null)[];
  verdicts: (MoveVerdict | null)[];
  /** Tactical pattern behind each move (Learn: Patterns to watch), when one fits. */
  patterns: (Pattern | null)[];
  turns: (1 | 2)[];
  exact: boolean;
}

function analysisView(): AnalysisView | null {
  if (!analysis) return null;
  const span = analysedSpan();
  const t = turns();
  const evals = Array.from({ length: game.history.length + 1 }, (_, i) => (i < span ? analysis!.evals[i] : undefined));
  const verdicts = judge(evals, game.history.map((h) => h.stored), t, analysis.exact);
  return {
    evals,
    scores: completeScores(evals, t),
    verdicts,
    patterns: verdicts.map((v, i) => (v ? movePattern(v, i, evals) : null)),
    turns: t,
    exact: analysis.exact,
  };
}

/** Pattern names are cached per move: the rules core replays a few moves for each. */
const patternCache = new Map<string, Pattern | null>();

function movePattern(v: MoveVerdict, i: number, evals: (PositionEval | undefined)[]): Pattern | null {
  if (game.start.variant === 'telo' || v.judgement === 'only') return null;
  const h = game.history[i];
  const bad = ['mistake', 'blunder', 'missed-win'].includes(v.judgement);
  const good = v.judgement === 'best' || v.judgement === 'good';
  const replyLine = evals[i + 1]?.pv ?? [];
  const bestLine = evals[i]?.pv ?? [];
  const key = [toFen(h.before), h.stored, v.judgement, replyLine.join(','), bestLine.join(',')].join('|');
  if (!patternCache.has(key)) {
    let pat: Pattern | null = null;
    try {
      pat = patternOf({ pos: h.before, opts: game.options, played: h.stored, replyLine, bestLine, bad, good });
    } catch {
      pat = null;
    }
    if (patternCache.size > 2000) patternCache.clear();
    patternCache.set(key, pat);
  }
  return patternCache.get(key)!;
}

const analysisExact = () => (game.start.variant === 'telo' && game.options.teloVariant === 'row') || proofAnalysis();

/**
 * Fanoron-dimy with the standard rules the proof search knows: every position is proven, so
 * the bar shows White wins / Draw / Black wins (or unknown while it is being proven), never a stone score.
 */
const proofAnalysis = () => game.start.variant === 'dimy';

/** Start (or continue) the analysis for positions not scored yet. */
function ensureAnalysis(): void {
  if (!showAnalysis) return;
  if (analysis?.running || analysis?.error) return;
  const startFenText = toFen(game.start);
  const moves = game.history.map((h) => h.stored);
  const span = analysedSpan();
  const evals = span && analysis ? analysis.evals.slice(0, span) : [];
  let from = 0;
  while (from < evals.length && evals[from]) from++;
  if (from > moves.length) return;
  const st: AnalysisState = { startFen: startFenText, moves, evals, running: true, exact: analysisExact() };
  analysis = st;
  st.stop = startAnalysis(
    {
      startFen: startFenText,
      moves,
      options: { ...game.options },
      movetimeMs: game.start.variant === 'tsivy' ? 400 : 250,
      // Proof search: which moves win, draw or lose for sure (dimy with tables, Sivy endgames).
      exactMs: game.start.variant === 'dimy' ? 700 : game.start.variant === 'tsivy' ? 150 : 0,
      // The dimy start needs about 1 s with the shipped 7-stone tables.
      exactFirstMs: game.start.variant === 'dimy' ? 4000 : undefined,
      proofOnly: proofAnalysis(),
      fromPly: from,
      telo: st.exact,
      tables: game.start.variant === 'dimy' || game.start.variant === 'tsivy' ? game.start.variant : undefined,
    },
    (e) => {
      if (analysis !== st) return;
      st.evals[e.ply] = e;
      render();
    },
    (err) => {
      if (analysis !== st) return;
      st.running = false;
      st.error = err;
      render();
    },
  );
}

function stopAnalysis(): void {
  analysis?.stop?.();
  analysis = null;
}

function toggleAnalysis(): void {
  showAnalysis = !showAnalysis;
  if (showAnalysis && analysis?.error) analysis = null;
  if (!showAnalysis && analysis?.running) stopAnalysis();
  render();
}

/** A stored move as shown to people, in the position before it. */
function shownMove(pos: Position, stored: string | null): string {
  if (!stored) return '';
  const m = parseLegal(pos, game.options, stored);
  return m ? toPointPath(pos, m) : stored;
}

function judgementName(v: MoveVerdict, view: AnalysisView): string {
  if (v.judgement === 'blunder' && (view.exact || v.proven === 'loss')) return t('Losing move');
  return t(JUDGEMENT_TEXT[v.judgement].name);
}

function renderAnalysis(): void {
  const sec = $('#analysis');
  const bar = $('#eval-bar');
  ($('#btn-analyse') as HTMLButtonElement).classList.toggle('on', showAnalysis);
  ($('#btn-analyse') as HTMLButtonElement).setAttribute('aria-pressed', String(showAnalysis));
  sec.hidden = !showAnalysis;
  const view = showAnalysis ? analysisView() : null;
  const n = game.history.length;
  const at = viewPly ?? n;
  const shownTurn = (at === 0 ? game.start : game.history[at - 1].after).turn as 1 | 2;
  const score = view?.scores[at] ?? null;
  bar.hidden = !showAnalysis;
  if (!showAnalysis || !view) return;

  // Eval bar for the position on the board.
  const w = whiteBar(score, shownTurn);
  bar.style.setProperty('--w', String(w === null ? 0.5 : (w + 1) / 2));
  bar.classList.toggle('unknown', w === null);
  // Dimy: only a proven result is shown. "…" while the proof runs, "?" if it could not be proven in time.
  const unknownText = proofAnalysis() && !analysis?.running && view.evals[at] ? '?' : '…';
  $('#eval-text').textContent = scoreText(score, shownTurn, view.exact) || unknownText;
  bar.title = scoreSentence(score, shownTurn, view.exact) || (proofAnalysis() ? t(unknownText === '?' ? 'Not proven in time.' : 'Proving…') : '');

  // Progress.
  const done = view.evals.filter(Boolean).length;
  const prog = $('#an-progress');
  if (analysis?.error) prog.textContent = analysis.error;
  else if (analysis?.running) prog.textContent = t('Analysing… {i} of {n}', { i: done, n: n + 1 });
  else prog.textContent = t(proofAnalysis() ? 'Exact, proven with endgame tables' : view.exact ? 'Exact, from the solved game' : 'Engine level 10');

  renderGraph(view, at);

  // The move that led here, and the position.
  const lines: string[] = [];
  if (at > 0) {
    const pm = game.history[at - 1];
    const v = view.verdicts[at - 1];
    const label = `${pm.before.moveNumber}${pm.before.turn === WHITE ? '.' : '…'} ${pm.pointPath}`;
    if (v) {
      const mark = JUDGEMENT_TEXT[v.judgement].mark;
      let t = `<b>${label}${mark && v.judgement !== 'best' ? ' ' + mark : ''}</b> <span class="j-${v.judgement}">${judgementName(v, view)}</span>`;
      if (v.best && v.best !== pm.stored && v.judgement !== 'only' && v.judgement !== 'best') t += '. ' + tr('Best was {m}', { m: `<b>${shownMove(pm.before, v.best)}</b>` });
      lines.push(t + '.');
      if (v.proven === 'loss' && v.judgement === 'blunder') lines.push(tr('Proven: this move loses with best play.'));
      const pat = view.patterns[at - 1];
      if (pat) lines.push(`<a class="pattern" href="learn.html#${PATTERN_LESSON[pat]}">${tr(PATTERN_TEXT[pat])}</a>`);
    } else lines.push(`<b>${label}</b>`);
  }
  const e = view.evals[at];
  if (e?.over === undefined && score) {
    // A proven value (below) replaces the engine's estimate.
    let t = e?.proof?.value && !proofAnalysis() ? '' : scoreSentence(score, shownTurn, view.exact);
    const pos = at === 0 ? game.start : game.history[at - 1].after;
    if (e?.best) t += (t ? ' ' : '') + tr('Best move: {m}.', { m: `<b>${shownMove(pos, e.best)}</b>` });
    lines.push(t);
    if (e?.proof) lines.push(proofText(e.proof, pos, proofAnalysis()));
  } else if (e?.over !== undefined) {
    lines.push(e.over === 0 ? tr('The game is drawn.') : tr('{name} has won.', { name: colorName(e.over as Color) }));
  } else if (e && proofAnalysis()) lines.push(tr('Not proven in time.'));
  else if (analysis?.running) lines.push(tr('Waiting for the engine…'));
  $('#an-move').innerHTML = lines.map((l) => `<span>${l}</span>`).join('');

  // Summary for each side.
  const rows = ([WHITE, BLACK] as (1 | 2)[]).map((c) => {
    const mine = view.verdicts.filter((v) => v && view.turns[v.ply] === c) as MoveVerdict[];
    const count = (...j: MoveVerdict['judgement'][]) => mine.filter((v) => j.includes(v.judgement)).length;
    const acc = accuracy(view.verdicts, c, view.turns);
    return `<tr><th><span class="disc ${c === WHITE ? 'white' : 'black'}"></span>${who(c)}</th>` +
      `<td>${acc === null ? '–' : Math.round(acc) + '%'}</td>` +
      `<td class="j-inaccuracy">${count('inaccuracy')}</td><td class="j-mistake">${count('mistake', 'missed-win')}</td><td class="j-blunder">${count('blunder')}</td></tr>`;
  });
  $('#an-summary').innerHTML =
    `<table><thead><tr><th></th><th title="${tr('Accuracy')}">${tr('Acc.')}</th><th title="${tr('Inaccuracies')}">?!</th><th title="${tr('Mistakes and missed wins')}">?</th><th title="${tr(view.exact ? 'Losing moves' : 'Blunders')}">??</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

/** What the proof search proved in a position: its value, and the moves that lose for sure. */
function proofText(p: NonNullable<PositionEval['proof']>, pos: Position, valueShown = false): string {
  const parts: string[] = [];
  if (valueShown) { /* the sentence above already gives the proven result */ }
  else if (p.value === 'draw') parts.push(tr('Proven: a draw with best play.'));
  else if (p.value) {
    const whiteWins = (p.value === 'win') === (pos.turn === WHITE);
    parts.push(tr(whiteWins ? 'Proven: White wins with best play.' : 'Proven: Black wins with best play.'));
  }
  const losing = provenLosing(p);
  if (losing.length) {
    const names = losing.map((m) => shownMove(pos, m)).sort();
    const shown = names.slice(0, 8).map((n) => `<b>${n}</b>`).join(', ');
    const more = names.length > 8 ? ' ' + tr('and {n} more', { n: names.length - 8 }) : '';
    parts.push(`<span class="losing">${tn(losing.length, 'A move that loses here with best play: {list}.', 'Moves that lose here with best play: {list}.', { list: shown + more })}</span>`);
  }
  return parts.join(' ');
}

function renderGraph(view: AnalysisView, at: number): void {
  const svg = $('#eval-graph') as unknown as SVGSVGElement;
  const W = Math.max(120, Math.round((svg as unknown as HTMLElement).clientWidth || 280));
  const H = Math.max(48, Math.round((svg as unknown as HTMLElement).clientHeight || 84));
  const n = game.history.length;
  const x = (i: number) => (n ? (i / n) * (W - 8) + 4 : W / 2);
  const y = (v: number) => H / 2 - v * (H / 2 - 4);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const pts: [number, number][] = [];
  view.scores.forEach((s, i) => {
    const v = whiteBar(s, view.turns[i]);
    if (v !== null) pts.push([x(i), y(v)]);
  });
  let area = '';
  let line = '';
  if (pts.length) {
    line = 'M' + pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join('L');
    area = `M${pts[0][0].toFixed(1)} ${H}L` + pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join('L') + `L${pts[pts.length - 1][0].toFixed(1)} ${H}Z`;
  }
  const marks = view.verdicts
    .filter((v): v is MoveVerdict => !!v && ['inaccuracy', 'mistake', 'missed-win', 'blunder'].includes(v.judgement))
    .map((v) => {
      const s = view.scores[v.ply + 1];
      const val = whiteBar(s, view.turns[v.ply + 1]) ?? 0;
      return `<circle class="mk j-${v.judgement}" cx="${x(v.ply + 1).toFixed(1)}" cy="${y(val).toFixed(1)}" r="3.6"><title>${judgementName(v, view)}</title></circle>`;
    })
    .join('');
  svg.innerHTML =
    `<rect class="g-bg" width="${W}" height="${H}" rx="8"/>` +
    `<path class="g-area" d="${area}"/>` +
    `<line class="g-mid" x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}"/>` +
    `<path class="g-line" d="${line}"/>` +
    `<line class="g-at" x1="${x(at)}" x2="${x(at)}" y1="0" y2="${H}"/>` +
    marks;
  svg.onclick = (ev) => {
    if (!n) return;
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    goTo(Math.round(((px - 4) / (W - 8)) * n));
  };
}

/** Points of the engine's best move in the position on the board, for the arrow. */
/** Stored moves proven to lose in the live position (analysis on), or null. */
function provenLosingNow(): Set<string> | null {
  if (!showAnalysis || viewPly !== null || animPos) return null;
  const e = analysisView()?.evals[game.history.length];
  const list = provenLosing(e?.proof);
  return list.length ? new Set(list) : null;
}

function bestPath(pos: Position): number[] | null {
  if (!showAnalysis || partial?.steps.length || animPos) return null;
  const at = viewPly ?? game.history.length;
  const e = analysisView()?.evals[at];
  if (!e?.best) return null;
  const m = parseLegal(pos, game.options, e.best);
  if (!m) return null;
  return m.type === 'drop' ? [m.to] : applyMove(pos, m, game.options).path;
}

// ---------------------------------------------------------------- opening explorer

function toggleExplorer(): void {
  showExplorer = !showExplorer;
  try {
    localStorage.setItem('fanorona.explorer', showExplorer ? '1' : '0');
  } catch {
    /* not remembered */
  }
  render();
}

/** Position the explorer describes: the one browsed to, or the live one (not a move half made). */
function explorerPosition(): Position {
  if (viewPly !== null) return viewPly === 0 ? game.start : game.history[viewPly - 1].after;
  return game.position;
}

const pct = (n: number, t: number) => Math.round((100 * n) / t);

function renderExplorer(): void {
  const btn = $('#btn-explore') as HTMLButtonElement;
  btn.classList.toggle('on', showExplorer);
  btn.setAttribute('aria-pressed', String(showExplorer));
  const sec = $('#explorer');
  sec.hidden = !showExplorer;
  if (!showExplorer) return;
  const body = $('#ex-body');
  const variant = game.start.variant;
  if (variant === 'telo') {
    $('#ex-source').textContent = '';
    body.innerHTML = `<p class="ex-empty">${t('Fanoron-telo is solved: every position has an exact result. Turn on Analyse to see whether each move wins, draws or loses.')}</p>`;
    return;
  }
  if (!explorerLoaded()) {
    body.innerHTML = `<p class="ex-empty muted">${t('Loading the opening games…')}</p>`;
    loadExplorer().then((d) => {
      if (d) render();
      else body.innerHTML = `<p class="ex-empty">${t('The opening games could not be loaded. Check the connection and try again.')}</p>`;
    });
    return;
  }
  const total = explorerGames(variant);
  $('#ex-source').textContent = t('{n} engine games', { n: total.toLocaleString(lang) });
  const pos = explorerPosition();
  const rows = explorerRows(pos, game.options);
  const at = viewPly ?? game.history.length;
  const next = game.history[at]?.stored;
  if (!rows.length) {
    const why = game.start.vela
      ? 'The opening games are normal games, not vela games.'
      : at === 0 ? 'No games start from this position.' : 'No games reached this position, or it is past the opening.';
    body.innerHTML = `<p class="ex-empty">${t(why)}</p>`;
    return;
  }
  const seg = (cls: string, n: number, total: number, label: string) => {
    const p = pct(n, total);
    return p ? `<span class="${cls}" style="width:${(100 * n) / total}%" title="${t(label)} ${p}%">${p >= 14 ? p + '%' : ''}</span>` : '';
  };
  body.innerHTML =
    `<table class="ex-table"><thead><tr><th>${t('Move')}</th><th class="n">${t('Games')}</th><th>${t('White · draw · Black')}</th></tr></thead><tbody>` +
    rows.map((r) => {
      const stored = toStored(pos, r.move);
      const played = stored === next;
      return `<tr data-ex="${stored}"${played ? ` class="played" title="${t('Played in this game')}"` : ''}>` +
        `<td class="mvt">${r.text}</td><td class="n">${r.games.toLocaleString(lang)}</td>` +
        `<td><div class="ex-bar" role="img" aria-label="${t('White wins {w}%, draws {d}%, Black wins {b}%', { w: pct(r.white, r.games), d: pct(r.draws, r.games), b: pct(r.black, r.games) })}">` +
        seg('w', r.white, r.games, 'White wins') + seg('d', r.draws, r.games, 'Draws') + seg('b', r.black, r.games, 'Black wins') +
        '</div></td></tr>';
    }).join('') +
    `</tbody></table><p class="ex-note">${t('From engine self-play at depth 4, not human games. The first move of each game was chosen at random.')}</p>`;
}

/** A move chosen in the explorer: follow the game if it is the next move, else play it when allowed. */
function onExplorerMove(stored: string): void {
  const at = viewPly ?? game.history.length;
  if (game.history[at]?.stored === stored) {
    goTo(at + 1 >= game.history.length ? null : at + 1);
    return;
  }
  if (viewPly !== null) {
    toast(t('Go to the current position to play this move.'));
    return;
  }
  if (game.result) return;
  if (!humanToMove()) return;
  const m = parseLegal(game.position, game.options, stored);
  if (!m) return;
  feedback(prefs, m.type === 'move' ? apply(m).captured.length : 0);
  commit(m);
  afterMove();
}

// ---------------------------------------------------------------- game records

function recordTags(): Record<string, string> {
  const opp = settings.mode === 'computer' ? `Computer level ${settings.level}` : 'Player';
  const players = settings.mode === 'computer'
    ? { White: settings.humanColor === WHITE ? 'You' : opp, Black: settings.humanColor === BLACK ? 'You' : opp }
    : { White: names[WHITE] || 'Player 1', Black: names[BLACK] || 'Player 2' };
  return { Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), ...players };
}

function openRecord(): void {
  ($('#record-text') as HTMLTextAreaElement).value = game.history.length ? game.toRecord(recordTags()) : '';
  $('#record-error').textContent = '';
  ($('#record-dialog') as HTMLDialogElement).showModal();
}

function importRecord(text: string): boolean {
  const err = $('#record-error');
  let loaded;
  try {
    loaded = loadRecord(text, settings.options);
  } catch (e) {
    const msg = e instanceof RecordError || e instanceof Error ? e.message : String(e);
    err.textContent = `${msg} ${t('The game was checked with the rule options of your games (New game → Rule options).')}`;
    return false;
  }
  leaveNet();
  stopSearch();
  stopAnalysis();
  archive();
  freshId(true);
  game = loaded.game;
  settings.variant = loaded.variant;
  settings.mode = 'local';
  settings.flipped = false;
  const name = (v?: string) => (v && v !== '?' ? v : undefined);
  names = {};
  if (name(loaded.tags.White)) names[WHITE] = name(loaded.tags.White);
  if (name(loaded.tags.Black)) names[BLACK] = name(loaded.tags.Black);
  const r = game.result;
  gameEndedManually = r && (r.reason === 'resignation' || r.reason === 'agreement') ? r : null;
  partial = null;
  pendingDir = null;
  lastMove = game.history[game.history.length - 1] ?? null;
  viewPly = game.history.length ? 0 : null;
  kbdCell = -1;
  showAnalysis = true;
  save();
  archive();
  render();
  const moves = Math.ceil(game.history.length / 2);
  toast(tn(moves, 'Game imported: {v}, {n} move.', 'Game imported: {v}, {n} moves.', { v: VARIANT_NAMES[loaded.variant] }));
  return true;
}

// ---------------------------------------------------------------- saved games

const OUTCOME_MARK = { win: 'W', loss: 'L', draw: '½', unfinished: '…' } as const;
const OUTCOME_NAME = { win: 'Won', loss: 'Lost', draw: 'Draw', unfinished: 'Unfinished' } as const;
const SHORT_REASON: Record<GameResult['reason'], string> = {
  'all-captured': 'all stones taken',
  blockade: 'blockade',
  vela: 'vela',
  'move-limit': 'move limit',
  'three-in-a-row': 'three in a row',
  repetition: 'repetition',
  'no-capture-limit': 'no captures',
  agreement: 'agreed',
  resignation: 'resignation',
};

function savedTitle(g: SavedGame): string {
  if (g.mode === 'computer') {
    return t('vs computer, level {n}', { n: g.level });
  }
  return t('{a} vs {b}', { a: g.names?.[WHITE] || t('Player 1'), b: g.names?.[BLACK] || t('Player 2') });
}

function savedWhen(iso: string, dateOnly = false): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  return dateOnly ? day : day + ', ' + d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
}

function savedTags(g: SavedGame): Record<string, string> {
  const opp = g.mode === 'computer' ? `Computer level ${g.level}` : '';
  const white = g.mode === 'computer' ? (g.humanColor === WHITE ? 'You' : opp) : g.names?.[WHITE] || 'Player 1';
  const black = g.mode === 'computer' ? (g.humanColor === BLACK ? 'You' : opp) : g.names?.[BLACK] || 'Player 2';
  return { Date: g.started.slice(0, 10).replace(/-/g, '.'), White: white, Black: black };
}

function gamesFilter(): string {
  return ((($('#games-dialog form') as HTMLFormElement).elements.namedItem('gv') as RadioNodeList).value) || 'all';
}

function renderGames(): void {
  const all = loadHistory();
  const v = gamesFilter();
  const list = v === 'all' ? all : all.filter((g) => g.variant === v);
  // Results against the computer, per level: the closest thing to a rating for now.
  const stats = $('#games-stats');
  if (v === 'all') {
    // Imported games are not the player's own results.
    const n = (o: string) => all.filter((g) => !g.imported && outcomeOf(g) === o).length;
    stats.innerHTML = all.length
      ? `<span>${tn(all.length, '<b>{n}</b> game', '<b>{n}</b> games')}</span><span>${t('<b>{n}</b> won', { n: n('win') })}</span><span>${t('<b>{n}</b> drawn', { n: n('draw') })}</span><span>${t('<b>{n}</b> lost', { n: n('loss') })}</span>`
      : '';
  } else {
    const rec = recordVsComputer(all, v as Variant);
    stats.innerHTML = rec.length
      ? `<span>${t('Against the computer:')}</span>` + rec.map((r) =>
        `<span class="lv" title="${t(levelName(r.level))}">${t('Level {n}', { n: r.level })} <b>+${r.win} =${r.draw} −${r.loss}</b></span>`).join('')
      : '';
  }
  $('#games-list').innerHTML = list.length
    ? list.map((g) => {
      const o = outcomeOf(g);
      const moves = Math.ceil(g.moves.length / 2);
      const how = g.result ? ` · ${t(SHORT_REASON[g.result.reason])}` : '';
      const side = g.mode === 'computer' ? ` · ${colorName(g.humanColor)}` : '';
      const now = g.id === gameId ? `<span class="now">${t('On the board')}</span>` : '';
      return `<li><button type="button" class="open" data-open="${g.id}"><span class="oc ${o}" title="${t(OUTCOME_NAME[o])}">${OUTCOME_MARK[o]}</span>` +
        `<span class="gi"><b>${escapeHtml(savedTitle(g))}${now}</b><small>${VARIANT_NAMES[g.variant]}${g.vela ? ' · vela' : ''}${side} · ${tn(moves, '{n} move', '{n} moves')}${how}</small>` +
        `<small>${savedWhen(g.started, g.imported)}${g.imported ? ' · ' + t('imported') : ''}</small></span></button>` +
        `<button type="button" class="del" data-del="${g.id}" aria-label="${t('Delete this game')}" title="${t('Delete')}"><svg aria-hidden="true"><use href="#i-trash" /></svg></button></li>`;
    }).join('')
    : `<li class="empty">${t(all.length ? 'No games of this kind yet.' : 'Your games will appear here as you play them.')}</li>`;
  ($('#btn-games-export') as HTMLButtonElement).disabled = !list.length;
  ($('#btn-games-clear') as HTMLButtonElement).hidden = !all.length;
}

function escapeHtml(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function openGames(): void {
  archive();
  renderGames();
  ($('#games-dialog') as HTMLDialogElement).showModal();
}

/** Puts a saved game on the board: finished games to review, unfinished ones to play on. */
function openSaved(id: string): void {
  const g = loadHistory().find((x) => x.id === id);
  if (!g) return;
  ($('#games-dialog') as HTMLDialogElement).close();
  if (g.id === gameId) return;
  leaveNet();
  stopSearch();
  stopAnalysis();
  archive();
  game = gameFromSaved(g);
  settings = { ...settings, variant: g.variant, mode: g.mode, level: g.level, humanColor: g.humanColor, options: withDefaults(g.options) };
  settings.flipped = g.mode === 'computer' && g.humanColor === BLACK;
  names = g.names ?? {};
  gameId = g.id;
  gameStarted = g.started;
  gameImported = !!g.imported;
  gameEndedManually = g.ended ?? null;
  partial = null;
  pendingDir = null;
  lastMove = game.history[game.history.length - 1] ?? null;
  viewPly = null;
  kbdCell = -1;
  save();
  render();
  toast(t(game.result ? 'Game opened. Use Analyse to review it.' : 'Game opened. Play on from here.'));
  maybeComputerMove();
}

function exportGames(): void {
  const v = gamesFilter();
  const list = loadHistory().filter((g) => v === 'all' || g.variant === v);
  const text = list.slice().reverse().map((g) => gameFromSaved(g).toRecord(savedTags(g))).join('\n');
  const blob = new Blob([text], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fanorona-games-${new Date().toISOString().slice(0, 10)}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * Adds the games of a record file (one or many, as written by "Save all as a file") to the
 * saved games, marked as imported. Games already saved are skipped; games that do not
 * replay with the current rule options are counted.
 */
function importGamesFile(text: string): void {
  const sameGame = (variant: string, moves: readonly string[]) => variant + '|' + moves.join(' ');
  const have = new Set(loadHistory().map((g) => sameGame(g.variant, g.moves)));
  let added = 0, skipped = 0, failed = 0;
  for (const rec of splitRecords(text)) {
    let loaded;
    try {
      loaded = loadRecord(rec, settings.options);
    } catch {
      failed++;
      continue;
    }
    const g = loaded.game;
    const moves = g.history.map((h) => h.stored);
    if (!moves.length) continue;
    if (have.has(sameGame(loaded.variant, moves))) {
      skipped++;
      continue;
    }
    have.add(sameGame(loaded.variant, moves));
    const d = loaded.tags.Date?.match(/^(\d{4})[.-](\d\d)[.-](\d\d)/);
    const when = d ? `${d[1]}-${d[2]}-${d[3]}T12:00:00.000Z` : new Date().toISOString();
    const fen = toFen(g.start);
    const name = (v?: string) => (v && v !== '?' ? v : undefined);
    const r = g.result;
    upsertGame({
      id: newGameId(),
      started: when,
      saved: new Date().toISOString(),
      variant: loaded.variant,
      mode: 'local',
      level: settings.level,
      humanColor: WHITE,
      options: { ...g.options },
      vela: g.start.vela,
      ...(fen !== startFen(loaded.variant, g.options) ? { fen } : {}),
      names: { [WHITE]: name(loaded.tags.White), [BLACK]: name(loaded.tags.Black) },
      moves,
      result: r,
      ended: r && (r.reason === 'resignation' || r.reason === 'agreement') ? r : null,
      imported: true,
    });
    added++;
  }
  renderGames();
  toast(t('Games added: {a}. Already saved: {s}. Not readable with your rule options: {f}.', { a: added, s: skipped, f: failed }));
}

// ---------------------------------------------------------------- dialogs

function miniBoard(variant: Variant, fen = startFen(variant)): string {
  const pos = parseFen(fen);
  const { width: w, height: h, next } = pos.geo;
  const s = 10;
  const p = 6;
  const xy = (c: number) => [p + (c % w) * s, p + (h - 1 - Math.floor(c / w)) * s];
  let d = '';
  for (let c = 0; c < pos.geo.size; c++) {
    for (const dir of [6, 8, 9, 7] as Dir[]) {
      const n = next[c * 10 + dir];
      if (n < 0) continue;
      const [x1, y1] = xy(c);
      const [x2, y2] = xy(n);
      d += `M${x1} ${y1}L${x2} ${y2}`;
    }
  }
  let stones = '';
  for (let c = 0; c < pos.geo.size; c++) {
    if (!pos.board[c]) continue;
    const [x, y] = xy(c);
    stones += `<circle cx="${x}" cy="${y}" r="3.6" fill="url(#g-${pos.board[c] === WHITE ? 'white' : 'black'})" stroke="${pos.board[c] === WHITE ? '#a89275' : '#000'}" stroke-width=".6"/>`;
  }
  const W = (w - 1) * s + p * 2;
  const H = (h - 1) * s + p * 2;
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect width="${W}" height="${H}" rx="4" fill="url(#g-wood)"/><path d="${d}" stroke="var(--board-line)" stroke-width=".8" fill="none"/>${stones}</svg>`;
}

function resultArt(r: GameResult): string {
  const stone = (x: number, y: number, c: Color, rad: number) =>
    `<ellipse cx="${x + 1}" cy="${y + rad * 0.25}" rx="${rad * 1.1}" ry="${rad}" fill="url(#g-shadow)"/>` +
    `<circle cx="${x}" cy="${y}" r="${rad}" fill="url(#g-${c === WHITE ? 'white' : 'black'})" stroke="${c === WHITE ? '#c9b79c' : '#000'}"/>`;
  const win = r.winner || 0;
  const back = win ? other(win) : BLACK;
  const front = win || WHITE;
  return `<svg viewBox="0 0 96 64">${stone(win ? 64 : 62, win ? 30 : 34, back, win ? 18 : 22)}${stone(win ? 38 : 34, 34, front, win ? 26 : 22)}</svg>`;
}

function showResult(): void {
  const r = game.result;
  if (!r) return;
  const dlg = $('#result-dialog') as HTMLDialogElement;
  $('#result-head').textContent = resultHeadline(r);
  const reason = t(REASONS[r.reason]);
  $('#result-text').textContent = reason[0].toUpperCase() + reason.slice(1) + '.';
  $('#result-art').innerHTML = resultArt(r);
  const pos = game.position;
  const moves = Math.ceil(game.history.length / 2);
  $('#result-stats').innerHTML = isTeloRow(pos, game.options)
    ? `<span>${moves}<small>${tn(moves, 'move', 'moves')}</small></span>`
    : `<span>${moves}<small>${tn(moves, 'move', 'moves')}</small></span><span>${countStones(pos, WHITE)}<small>${t('white left')}</small></span><span>${countStones(pos, BLACK)}<small>${t('black left')}</small></span>`;
  // Vela: offered after a decisive game of Fanoron-tsivy or Fanoron-dimy (spec section 9).
  const vela = $('#btn-vela') as HTMLButtonElement;
  vela.hidden = !(r.winner && game.start.variant !== 'telo' && !game.start.vela);
  setTimeout(() => dlg.showModal(), 500);
}

function startVela(): void {
  const r = game.result;
  if (!r || !r.winner) return;
  // The previous loser plays White and moves first; the previous winner gives the vela with Black.
  const loser = other(r.winner);
  if (net) {
    void netNewGame({ hostColor: net.state?.hostColor === loser ? WHITE : BLACK, vela: BLACK });
    return;
  }
  if (settings.mode === 'computer') settings.humanColor = settings.humanColor === loser ? WHITE : BLACK;
  newGame(BLACK);
}

function stopSearch(): void {
  cancelSearch();
  searchToken++;
  thinking = false;
  animPos = null;
  slide = null;
}

function newGame(vela?: Color): void {
  if (net) {
    void netNewGame({ vela });
    return;
  }
  archive();
  freshId();
  viewPly = null;
  stopSearch();
  partial = null;
  pendingDir = null;
  lastMove = null;
  gameEndedManually = null;
  names = {};
  stopAnalysis();
  game = new Game({ variant: settings.variant, options: settings.options, vela });
  settings.flipped = settings.mode === 'computer' && settings.humanColor === BLACK;
  kbdCell = -1;
  save();
  render();
  maybeComputerMove();
}

function undo(): void {
  viewPly = null;
  if (partial && partial.steps.length) {
    partial = { from: partial.from, steps: partial.steps.slice(0, -1) };
    pendingDir = null;
    render();
    return;
  }
  if (net) return;
  stopSearch();
  partial = null;
  pendingDir = null;
  gameEndedManually = null;
  if (!game.history.length) return;
  game.undo();
  if (settings.mode === 'computer') {
    while (game.history.length && game.position.turn !== settings.humanColor) game.undo();
  }
  lastMove = game.history[game.history.length - 1] ?? null;
  save();
  render();
  maybeComputerMove();
}

/** Resignation or agreed draw; in a two-device game, sent to the other phone first (remote: it came from there). */
function endManually(result: GameResult, remote = false): void {
  if (game.result) return;
  if (net && !remote) {
    void netEnd(result);
    return;
  }
  gameEndedManually = result;
  game.finish(result);
  stopSearch();
  partial = null;
  pendingDir = null;
  save();
  archive();
  shareFinished();
  render();
  showResult();
}

function confirmDialog(title: string, text: string, ok: string): Promise<boolean> {
  const dlg = $('#confirm-dialog') as HTMLDialogElement;
  $('#confirm-head').textContent = title;
  $('#confirm-text').textContent = text;
  $('#btn-confirm').textContent = ok;
  dlg.returnValue = '';
  dlg.showModal();
  return new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true }));
}

function openNewGameDialog(): void {
  const f = $('#new-form') as HTMLFormElement;
  const o = settings.options;
  (f.elements.namedItem('variant') as RadioNodeList).value = settings.variant;
  $('#mode-host').hidden = !canHost() && !net;
  (f.elements.namedItem('mode') as RadioNodeList).value = net ? 'host' : settings.mode;
  (f.elements.namedItem('level') as HTMLSelectElement).value = String(settings.level);
  (f.elements.namedItem('color') as HTMLSelectElement).value = settings.humanColor === WHITE ? 'w' : 'b';
  (f.elements.namedItem('openingSingleStep') as HTMLInputElement).checked = o.openingSingleStep;
  (f.elements.namedItem('blockade') as HTMLSelectElement).value = o.blockade;
  (f.elements.namedItem('repetition') as HTMLInputElement).checked = o.repetitionDraw > 0;
  (f.elements.namedItem('noCapture') as HTMLInputElement).value = String(o.noCaptureLimit / 2);
  (f.elements.namedItem('velaStyle') as HTMLSelectElement).value = o.velaStyle;
  (f.elements.namedItem('velaThresholdTsivy') as HTMLInputElement).value = String(o.velaThresholdTsivy);
  (f.elements.namedItem('velaThresholdDimy') as HTMLInputElement).value = String(o.velaThresholdDimy);
  (f.elements.namedItem('velaMustLeaveCapture') as HTMLInputElement).checked = o.velaMustLeaveCapture;
  (f.elements.namedItem('teloNoCenterOpening') as HTMLInputElement).checked = o.teloNoCenterOpening;
  (f.elements.namedItem('teloLineNeedsMoved') as HTMLInputElement).checked = o.teloLineNeedsMoved;
  (f.elements.namedItem('teloBlockade') as HTMLSelectElement).value = o.teloBlockade;
  (f.elements.namedItem('teloStart') as HTMLSelectElement).value = o.teloStart;
  (f.elements.namedItem('teloRepetition') as HTMLSelectElement).value = String(o.teloRepetitionDraw);
  (f.elements.namedItem('teloMoveLimit') as HTMLInputElement).value = String(o.teloMoveLimit);
  syncForm();
  ($('#new-dialog') as HTMLDialogElement).showModal();
}

function syncForm(): void {
  const f = $('#new-form') as HTMLFormElement;
  const mode = (f.elements.namedItem('mode') as RadioNodeList).value;
  $('#computer-opts').hidden = mode !== 'computer' && mode !== 'host';
  $('#level-opt').hidden = mode === 'host';
  $('#host-help').hidden = mode !== 'host' || net?.seat === 'guest';
  const changed = optionsFromForm(f);
  const differs = (Object.keys(DEFAULT_OPTIONS) as (keyof RuleOptions)[]).some((k) => changed[k] !== DEFAULT_OPTIONS[k]);
  $('#rules-badge').textContent = t(differs ? 'changed' : 'agreed rules');
}

function blockadeRule(v: string): RuleOptions['blockade'] {
  return v === 'draw' || v === 'win' ? v : 'lose';
}

function optionsFromForm(f: HTMLFormElement): RuleOptions {
  const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement).value;
  const checked = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).checked;
  const nc = Math.max(0, Math.round(Number(val('noCapture')) || 0));
  const count = (n: string, d: number) => {
    const v = Math.round(Number(val(n)));
    return val(n) !== '' && Number.isFinite(v) && v >= 0 ? v : d;
  };
  // Settled rules (D1, D3, D8) keep the core's defaults; the rest are switchable here.
  return withDefaults({
    openingSingleStep: checked('openingSingleStep'),
    blockade: blockadeRule(val('blockade')),
    repetitionDraw: checked('repetition') ? 3 : 0,
    noCaptureLimit: nc * 2,
    velaStyle: val('velaStyle') as RuleOptions['velaStyle'],
    velaThresholdTsivy: count('velaThresholdTsivy', DEFAULT_OPTIONS.velaThresholdTsivy),
    velaThresholdDimy: count('velaThresholdDimy', DEFAULT_OPTIONS.velaThresholdDimy),
    velaMustLeaveCapture: checked('velaMustLeaveCapture'),
    teloNoCenterOpening: checked('teloNoCenterOpening'),
    teloLineNeedsMoved: checked('teloLineNeedsMoved'),
    teloBlockade: blockadeRule(val('teloBlockade')),
    teloStart: val('teloStart') === 'rows' ? 'rows' : 'empty',
    teloRepetitionDraw: count('teloRepetition', DEFAULT_OPTIONS.teloRepetitionDraw),
    teloMoveLimit: count('teloMoveLimit', DEFAULT_OPTIONS.teloMoveLimit),
  });
}

function applyNewGameForm(): void {
  const f = $('#new-form') as HTMLFormElement;
  const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | RadioNodeList).value;
  if (val('mode') === 'host') {
    const c = val('color');
    const mine: Color = c === 'r' ? (Math.random() < 0.5 ? WHITE : BLACK) : c === 'b' ? BLACK : WHITE;
    const setup: NetSetup = { variant: val('variant') as Variant, options: optionsFromForm(f), vela: 0 };
    if (net) void netNewGame({ setup, hostColor: net.seat === 'host' ? mine : other(mine) });
    else void startHosting(setup, mine);
    return;
  }
  leaveNet();
  settings.variant = val('variant') as Variant;
  settings.mode = val('mode') as Mode;
  settings.level = Number(val('level'));
  const c = val('color');
  settings.humanColor = c === 'r' ? (Math.random() < 0.5 ? WHITE : BLACK) : c === 'b' ? BLACK : WHITE;
  settings.options = optionsFromForm(f);
  newGame();
}

function openSettings(): void {
  const f = $('#settings-form') as HTMLFormElement;
  for (const k of ['hints', 'lastMove', 'coords', 'sound', 'haptics', 'autoUpdate'] as const) {
    (f.elements.namedItem(k) as HTMLInputElement).checked = prefs[k];
  }
  (f.elements.namedItem('anim') as HTMLSelectElement).value = prefs.anim;
  (f.elements.namedItem('theme') as HTMLSelectElement).value = prefs.theme;
  ($('#share-switch') as HTMLElement).hidden = !sharingAvailable();
  (f.elements.namedItem('share') as HTMLInputElement).checked = shareState().choice === 'yes';
  void refreshTablesRow('tsivy');
  ($('#settings-dialog') as HTMLDialogElement).showModal();
}

// ---------------------------------------------------------------- endgame tables download

const tablesDownload = new Map<TableGame, AbortController>();
const tableRow = (g: TableGame) => $(`#tables-row-${g}`);

async function refreshTablesRow(g: TableGame): Promise<void> {
  if (tablesDownload.has(g)) return;
  const row = tableRow(g);
  const have = await hasFullTables(g);
  const n = TABLE_SETS[g].stones;
  (row.querySelector('button') as HTMLButtonElement).textContent = have ? t('Remove') : t('Download');
  (row.querySelector('[data-status]') as HTMLElement).textContent = have
    ? t('Endgame tables up to {n} stones are on this device.', { n })
    : t('Endgame tables up to {n} stones ({mb} MB): the computer and the analysis prove more positions', { n, mb: TABLE_SETS[g].mb });
}

async function toggleTables(g: TableGame): Promise<void> {
  const row = tableRow(g);
  const btn = row.querySelector('button') as HTMLButtonElement;
  const status = row.querySelector('[data-status]') as HTMLElement;
  const running = tablesDownload.get(g);
  if (running) {
    running.abort();
    return;
  }
  if (await hasFullTables(g)) {
    await removeFullTables(g);
    tablesChanged();
    if (analysis && !analysis.running) analysis = null;
    void refreshTablesRow(g);
    return;
  }
  const ctl = new AbortController();
  tablesDownload.set(g, ctl);
  btn.textContent = t('Cancel');
  try {
    await downloadFullTables(g, (f) => {
      status.textContent = t('Downloading… {n}%', { n: Math.round(f * 100) });
    }, ctl.signal);
    tablesChanged();
    tablesDownload.delete(g);
    await refreshTablesRow(g);
    toast(t('Endgame tables ready: used from the next computer move and analysis.'));
  } catch {
    tablesDownload.delete(g);
    await refreshTablesRow(g);
    if (!ctl.signal.aborted) status.textContent = t('The download failed. Check the connection and try again.');
  }
}

function readSettings(): void {
  const f = $('#settings-form') as HTMLFormElement;
  const on = (k: string) => (f.elements.namedItem(k) as HTMLInputElement).checked;
  prefs = {
    hints: on('hints'),
    lastMove: on('lastMove'),
    coords: on('coords'),
    sound: on('sound'),
    haptics: on('haptics'),
    anim: (f.elements.namedItem('anim') as HTMLSelectElement).value as Prefs['anim'],
    theme: (f.elements.namedItem('theme') as HTMLSelectElement).value as Prefs['theme'],
    autoUpdate: on('autoUpdate'),
  };
  savePrefs(prefs);
  if (sharingAvailable()) {
    const share = on('share');
    if (share !== (shareState().choice === 'yes')) {
      setShareChoice(share ? 'yes' : 'no');
      if (share) void flushShared();
    }
  }
  applyTheme(prefs);
  if (prefs.sound) unlockAudio(prefs);
  render();
}

// ---------------------------------------------------------------- browsing the moves

function goTo(ply: number | null): void {
  if (thinking || animPos) return;
  const n = game.history.length;
  if (ply !== null) ply = Math.max(0, Math.min(n, ply));
  viewPly = ply === n ? null : ply;
  if (viewPly !== null) {
    partial = null;
    pendingDir = null;
  }
  render();
}

// ---------------------------------------------------------------- keyboard on the board

function moveCursor(key: string): boolean {
  const geo = game.position.geo;
  const w = geo.width;
  const h = geo.height;
  if (kbdCell < 0) {
    const mov = [...movableStones()];
    kbdCell = mov[0] ?? Math.floor(geo.size / 2);
    return true;
  }
  let f = kbdCell % w;
  let r = (kbdCell - f) / w;
  const s = settings.flipped ? -1 : 1;
  if (key === 'ArrowLeft') f -= s;
  else if (key === 'ArrowRight') f += s;
  else if (key === 'ArrowUp') r += s;
  else if (key === 'ArrowDown') r -= s;
  else return false;
  f = Math.max(0, Math.min(w - 1, f));
  r = Math.max(0, Math.min(h - 1, r));
  kbdCell = r * w + f;
  return true;
}

function onBoardKey(e: KeyboardEvent): void {
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    moveCursor(e.key);
    renderBoard();
    $('#cursor-say').textContent = pointLabel(kbdCell);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
    if (kbdCell < 0) moveCursor('ArrowUp');
    else onPointClick(kbdCell);
    $('#cursor-say').textContent = pointLabel(kbdCell);
  }
}

// ---------------------------------------------------------------- wiring

function init(): void {
  void removeObsoleteTables();
  applyTheme(prefs);
  translateDom();
  const langSel = $('#lang-select') as HTMLSelectElement;
  langSel.innerHTML = LANGS.map((l) => `<option value="${l.code}">${l.name}</option>`).join('');
  langSel.value = lang;
  langSel.addEventListener('change', (e) => {
    e.stopPropagation();
    setLang(langSel.value as Lang);
    save();
    location.reload();
  });
  const levelSel = $('#new-form').querySelector('select[name=level]') as HTMLSelectElement;
  levelSel.innerHTML = LEVEL_NAMES.map((n, i) => `<option value="${i + 1}">${i + 1}. ${t(n)}</option>`).join('');

  load();
  if (game.history.length) lastMove = game.history[game.history.length - 1];
  render();
  for (const el of document.querySelectorAll<HTMLElement>('.mini')) el.innerHTML = miniBoard(el.dataset.v as Variant);

  const board = $('#board');
  // Find the point from the click position: the board is redrawn often, so the element under
  // the pointer at mousedown may be gone by the time the click fires.
  board.addEventListener('click', (e) => {
    const svg = board as unknown as SVGSVGElement;
    const m = svg.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const { xy } = geometryOf(game.position);
    for (let c = 0; c < game.position.geo.size; c++) {
      const [x, y] = xy(c);
      if (Math.hypot(pt.x - x, pt.y - y) <= 50) {
        onPointClick(c);
        return;
      }
    }
  });
  board.addEventListener('keydown', onBoardKey);
  board.addEventListener('focus', () => {
    if (!board.matches(':focus-visible')) return;
    if (kbdCell < 0) moveCursor('');
    renderBoard();
  });
  $('#btn-end').addEventListener('click', endMove);
  $('#btn-live').addEventListener('click', () => goTo(null));
  $('#nav-first').addEventListener('click', () => goTo(0));
  $('#nav-prev').addEventListener('click', () => goTo((viewPly ?? game.history.length) - 1));
  $('#nav-next').addEventListener('click', () => goTo((viewPly ?? game.history.length) + 1));
  $('#nav-last').addEventListener('click', () => goTo(null));
  $('#moves').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-ply]');
    if (b) goTo(Number(b.dataset.ply));
  });
  $('#btn-approach').addEventListener('click', () => pendingDir !== null && addStep({ dir: pendingDir, cap: 'A' }));
  $('#btn-withdraw').addEventListener('click', () => pendingDir !== null && addStep({ dir: pendingDir, cap: 'W' }));
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-new').addEventListener('click', openNewGameDialog);
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-games').addEventListener('click', openGames);
  $('#games-dialog form').addEventListener('change', renderGames);
  $('#games-list').addEventListener('click', async (e) => {
    const t = e.target as Element;
    const open = t.closest<HTMLElement>('[data-open]');
    if (open) return openSaved(open.dataset.open!);
    const del = t.closest<HTMLElement>('[data-del]');
    if (del) {
      deleteGame(del.dataset.del!);
      if (del.dataset.del === gameId) freshId(gameImported);
      renderGames();
    }
  });
  $('#btn-games-export').addEventListener('click', exportGames);
  ($('#games-file') as HTMLInputElement).addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) importGamesFile(await f.text());
  });
  $('#btn-games-clear').addEventListener('click', async () => {
    if (await confirmDialog(t('Delete all games?'), t('Every saved game on this device is deleted. Save them as a file first to keep them.'), t('Delete all'))) {
      clearHistory();
      freshId(gameImported);
      renderGames();
    }
  });
  $('#btn-flip').addEventListener('click', () => {
    settings.flipped = !settings.flipped;
    save();
    render();
  });
  $('#btn-record').addEventListener('click', openRecord);
  $('#btn-analyse').addEventListener('click', toggleAnalysis);
  $('#btn-explore').addEventListener('click', toggleExplorer);
  $('#ex-body').addEventListener('click', (e) => {
    const r = (e.target as Element).closest<HTMLElement>('[data-ex]');
    if (r) onExplorerMove(r.dataset.ex!);
  });
  const recText = $('#record-text') as HTMLTextAreaElement;
  $('#btn-record-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(recText.value);
      toast(t('Game record copied.'));
    } catch {
      recText.select();
      toast(t('Could not copy. Your browser blocked the clipboard.'));
    }
  });
  $('#btn-record-save').addEventListener('click', () => {
    const blob = new Blob([recText.value], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fanorona-${game.start.variant === 'tsivy' ? 'sivy' : game.start.variant}-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('#btn-record-paste').addEventListener('click', async () => {
    try {
      recText.value = await navigator.clipboard.readText();
      $('#record-error').textContent = '';
    } catch {
      recText.focus();
      toast(t('Paste with the keyboard or a long press: your browser blocked the clipboard.'));
    }
  });
  ($('#record-file') as HTMLInputElement).addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    if (f) recText.value = await f.text();
    input.value = '';
    $('#record-error').textContent = '';
  });
  $('#btn-record-import').addEventListener('click', () => {
    if (importRecord(recText.value)) ($('#record-dialog') as HTMLDialogElement).close();
  });
  $('#btn-resign').addEventListener('click', async () => {
    if (game.result) return;
    const loser = net ? net.color : settings.mode === 'computer' ? settings.humanColor : game.position.turn;
    const text = net ? t('The other player wins the game.') : settings.mode === 'computer' ? t('The computer wins the game.') : t('{a} resigns and {b} wins.', { a: colorName(loser), b: colorName(other(loser)) });
    if (await confirmDialog(t('Resign?'), text, t('Resign'))) endManually({ winner: other(loser), reason: 'resignation' });
  });
  $('#btn-draw').addEventListener('click', async () => {
    if (game.result) return;
    if (net) return void netDraw();
    if (await confirmDialog(t('Agree a draw?'), t('The game ends as a draw by agreement.'), t('Agree draw'))) {
      endManually({ winner: 0, reason: 'agreement' });
    }
  });

  const form = $('#new-form') as HTMLFormElement;
  form.addEventListener('change', syncForm);
  form.addEventListener('submit', (e) => {
    if ((e.submitter as HTMLButtonElement | null)?.value === 'start') applyNewGameForm();
  });
  $('#btn-rules-reset').addEventListener('click', () => {
    const tmp = settings.options;
    settings.options = withDefaults();
    openNewGameDialog();
    settings.options = tmp;
  });
  $('#settings-form').addEventListener('change', readSettings);
  for (const g of ['tsivy'] as const) tableRow(g).querySelector('button')!.addEventListener('click', () => void toggleTables(g));

  const result = $('#result-dialog') as HTMLDialogElement;
  // After a game, ask once about sharing games for the study (only when a receiver is set up).
  result.addEventListener('close', () => setTimeout(maybeAskToShare, 300));
  const shareDlg = $('#share-dialog') as HTMLDialogElement;
  shareDlg.addEventListener('close', () => {
    if (shareDlg.returnValue !== 'yes' && shareDlg.returnValue !== 'no') return;
    setShareChoice(shareDlg.returnValue);
    if (shareDlg.returnValue === 'yes') {
      shareFinished();
      toast(t('Thank you. Your finished games will be shared anonymously.'));
    }
  });
  $('#btn-vela').addEventListener('click', () => {
    result.close();
    startVela();
  });
  $('#btn-again').addEventListener('click', () => {
    result.close();
    newGame();
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('dialog')) return;
    if (e.key === 'Enter' && !t.closest('button, select, input, a')) endMove();
    if (e.key === 'Escape' && !(partial && partial.steps.length)) {
      partial = null;
      pendingDir = null;
      render();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
    if (!t.closest('#board, input, select') && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      goTo((viewPly ?? game.history.length) + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  });

  $('#btn-host').addEventListener('click', () => void openHostDialog());
  $('#host-addr').addEventListener('change', (e) => {
    if (net?.host) net.host.addr = (e.target as HTMLSelectElement).value;
    renderHost();
  });
  $('#btn-host-stop').addEventListener('click', async () => {
    if (await confirmDialog(t('Stop hosting?'), t('The other phone can no longer play this game. The game stays on this phone.'), t('Stop hosting'))) {
      leaveNet();
      render();
      toast(t('Hosting stopped.'));
    }
  });
  $('#btn-host-free').addEventListener('click', async () => {
    const n = net;
    if (!n) return;
    try {
      netApply(await n.client.freeSeat());
      toast(t('Another phone can join now.'));
    } catch {
      toast(t('That did not work. Try again.'));
    }
  });
  setupJoining();

  maybeComputerMove();

  void flushShared();

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    if (Capacitor.isNativePlatform()) {
      // The Android app serves its files from the phone (and swaps them in updates): no offline cache,
      // which could keep serving files of an older version. Remove the one older versions registered.
      navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister())).catch(() => {});
      // Its file cache too (fanorona-v*); the downloaded endgame tables (fanorona-tables-v1) stay.
      if ('caches' in self) {
        caches.keys().then((ks) => ks.filter((k) => /^fanorona-v\d/.test(k)).forEach((k) => void caches.delete(k))).catch(() => {});
      }
    } else {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }
  setupUpdates({ auto: () => prefs.autoUpdate, toast });
}

// ---------------------------------------------------------------- two-device games

/** A game played with another phone through the host phone's server (netgame.ts). */
interface Net {
  client: NetClient;
  seat: 'host' | 'guest';
  /** This device's colour in the game on the board. */
  color: Color;
  /** The server's game number shown on the board, or -1 before the first state. */
  game: number;
  /** The server answered the last request (null: not known yet). */
  link: boolean | null;
  state: NetState | null;
  /** A move of ours that the server has not confirmed yet. */
  outbox: { ply: number; stored: string } | null;
  sending: boolean;
  /** Host only: this phone's addresses on the local network and the server's port. */
  host?: { addresses: string[]; port: number; addr: string };
  /** State updates are applied one at a time (remote moves are animated). */
  queue: Promise<void>;
}
let net: Net | null = null;
const NET_KEY = 'fanorona.net';
interface SavedNet {
  base: string;
  key: string;
  token: string;
  seat: 'host' | 'guest';
  /** The server's game number on the board, so a reload doesn't start a new saved game. */
  game?: number;
}

function makeNet(client: NetClient, seat: Net['seat'], color: Color): Net {
  return { client, seat, color, game: -1, link: null, state: null, outbox: null, sending: false, queue: Promise.resolve() };
}

function saveNet(): void {
  try {
    if (!net) localStorage.removeItem(NET_KEY);
    else {
      const s: SavedNet = { ...net.client.target, token: net.client.token, seat: net.seat, game: net.game };
      localStorage.setItem(NET_KEY, JSON.stringify(s));
    }
  } catch {
    /* storage unavailable */
  }
}

function savedNet(): SavedNet | null {
  try {
    const s = JSON.parse(localStorage.getItem(NET_KEY) ?? 'null') as SavedNet | null;
    return s && typeof s.base === 'string' && typeof s.key === 'string' && typeof s.token === 'string' ? s : null;
  } catch {
    return null;
  }
}

/** Ends this device's part in the two-device game; the host also stops its server. */
function leaveNet(): void {
  const n = net;
  if (!n) return;
  net = null;
  n.client.stop();
  saveNet();
  if (n.seat === 'host') void LocalGame.stop().catch(() => {});
  ($('#host-dialog') as HTMLDialogElement).close();
  renderHost();
}

function runNet(n: Net): void {
  void n.client.run(
    (s) => {
      if (net === n) netApply(s);
    },
    (ok, e) => {
      if (net !== n) return;
      n.link = ok;
      if (!ok && e instanceof NetError && e.status === 403) {
        leaveNet();
        toast(t('The two-device game has ended.'));
      }
      render();
      renderHost();
    },
  );
}

/** Applies a state from the server, after any update still being applied. */
function netApply(s: NetState): void {
  const n = net;
  if (!n) return;
  n.queue = n.queue.then(() => applyNetState(n, s)).catch(() => {});
}

async function applyNetState(n: Net, s: NetState): Promise<void> {
  if (net !== n) return;
  // Answers can arrive out of order: keep the newest.
  if (n.state && s.v < n.state.v) return;
  const before = n.state;
  n.state = s;
  n.color = s.color;
  if (!s.setup) {
    render();
    renderHost();
    return;
  }
  if (n.outbox && s.moves.length > n.outbox.ply) n.outbox = null;
  const local = game.history.map((h) => h.stored);
  const known = n.outbox ? local.slice(0, n.outbox.ply) : local;
  const follows = s.game === n.game && s.moves.length >= known.length && known.every((m, i) => s.moves[i] === m);
  if (!follows) {
    netRebuild(n, s);
  } else {
    for (const stored of s.moves.slice(local.length)) {
      const m = parseLegal(game.position, game.options, stored);
      if (!m) {
        toast(t('The two phones disagree about a move. Start a new game.'));
        break;
      }
      if (m.type === 'drop' || prefs.anim === 'off' || document.hidden) feedback(prefs, apply(m).captured.length);
      else await animate(m);
      if (net !== n) return;
      commit(m, true);
      afterMove();
    }
    if (s.end && !game.result) endManually(s.end, true);
  }
  if (s.offer && s.offer !== n.color && before?.offer !== s.offer && !game.result) toast(t('The other player offers a draw. Tap Draw to accept.'));
  render();
  renderHost();
}

/** Puts the server's game on the board (a new game, or after the two phones lost step). */
function netRebuild(n: Net, s: NetState): void {
  const setup = s.setup!;
  stopSearch();
  stopAnalysis();
  if (n.game !== s.game) {
    archive();
    freshId();
  }
  n.game = s.game;
  n.outbox = null;
  settings.variant = setup.variant;
  settings.options = withDefaults(setup.options);
  settings.mode = 'local';
  settings.flipped = n.color === BLACK;
  game = gameFromSaved({ variant: setup.variant, options: settings.options, vela: setup.vela, moves: s.moves, ended: s.end });
  if (game.history.length !== s.moves.length) toast(t('The two phones disagree about a move. Start a new game.'));
  names = {};
  gameEndedManually = s.end;
  partial = null;
  pendingDir = null;
  lastMove = game.history[game.history.length - 1] ?? null;
  viewPly = null;
  kbdCell = -1;
  save();
  saveNet();
}

/** Sends our move; on a lost connection it is sent again until the server answers. */
async function flushOutbox(): Promise<void> {
  const n = net;
  if (!n || !n.outbox || n.sending) return;
  const o = n.outbox;
  n.sending = true;
  try {
    const s = await n.client.move(o.ply, o.stored);
    if (n.outbox === o) n.outbox = null;
    netApply(s);
  } catch (e) {
    if (net !== n) return;
    if (e instanceof NetError && e.status) {
      // The server said no (not our turn, or the game moved on): take its game.
      if (n.outbox === o) n.outbox = null;
      if (e.state) netApply(e.state);
      else toast(t('The other phone did not take the move.'));
    } else setTimeout(() => void flushOutbox(), 3000);
  } finally {
    n.sending = false;
  }
}

/** Starts a new game in the two-device session; the other phone follows. */
async function netNewGame(o: { setup?: NetSetup; hostColor?: Color; vela?: Color } = {}): Promise<void> {
  const n = net;
  if (!n) return;
  const cur = n.state?.setup;
  const setup = o.setup ?? { variant: cur?.variant ?? settings.variant, options: cur?.options ?? settings.options, vela: o.vela ?? 0 };
  const hostColor = o.hostColor ?? n.state?.hostColor ?? WHITE;
  try {
    netApply(await n.client.setup(setup, hostColor, !!game.result));
  } catch (e) {
    toast(e instanceof NetError && e.code === 'playing' ? t('You can start a new game once this one is over.') : t('Could not reach the other phone.'));
  }
}

async function netEnd(result: GameResult): Promise<void> {
  const n = net;
  if (!n) return;
  try {
    netApply(await n.client.end(result));
  } catch {
    toast(t('Could not reach the other phone.'));
  }
}

async function netDraw(): Promise<void> {
  const n = net;
  if (!n || game.result) return;
  const offer = n.state?.offer ?? 0;
  if (offer && offer !== n.color) {
    if (await confirmDialog(t('Accept the draw?'), t('The other player offers a draw. The game ends as a draw by agreement.'), t('Agree draw'))) {
      await netEnd({ winner: 0, reason: 'agreement' });
    }
    return;
  }
  const on = offer !== n.color;
  if (on && !(await confirmDialog(t('Offer a draw?'), t('The other player can accept it until the next move.'), t('Offer draw')))) return;
  try {
    netApply(await n.client.offerDraw(on));
    toast(t(on ? 'Draw offered.' : 'Draw offer withdrawn.'));
  } catch {
    toast(t('Could not reach the other phone.'));
  }
}

/** Starts this phone's server and the first game, then shows the QR code. */
async function startHosting(setup: NetSetup, hostColor: Color): Promise<void> {
  let st: HostStatus;
  try {
    st = await LocalGame.start();
  } catch {
    st = { running: false, addresses: [] };
  }
  if (!st.running || !st.port || !st.key || !st.token) {
    toast(t('This phone could not start the game server.'));
    return;
  }
  if (net && net.seat !== 'host') leaveNet();
  else if (net) {
    net.client.stop();
    net = null;
  }
  const n = makeNet(new NetClient({ base: `http://127.0.0.1:${st.port}`, key: st.key }, st.token), 'host', hostColor);
  n.host = { addresses: st.addresses, port: st.port, addr: st.addresses[0] ?? '' };
  net = n;
  saveNet();
  try {
    netApply(await n.client.setup(setup, hostColor));
  } catch {
    toast(t('This phone could not start the game server.'));
    leaveNet();
    return;
  }
  runNet(n);
  void openHostDialog();
}

/** Takes the guest seat in a game hosted by another phone. */
async function joinGame(target: NetTarget): Promise<void> {
  if (net && net.client.target.base === target.base && net.client.target.key === target.key) return;
  const old = savedNet();
  const token = old && old.base === target.base && old.key === target.key ? old.token : '';
  const client = new NetClient(target, token);
  try {
    await client.join();
  } catch (e) {
    toast(
      e instanceof NetError && e.code === 'full'
        ? t('This game already has two players.')
        : e instanceof NetError && e.status === 403
          ? t('This game has ended. Ask the other player for a new QR code.')
          : t('Could not reach the other phone. Check that both phones are on the same Wi-Fi.'),
    );
    return;
  }
  leaveNet();
  const n = makeNet(client, 'guest', BLACK);
  net = n;
  saveNet();
  try {
    netApply(await client.fetchState());
  } catch {
    /* the run loop keeps trying */
  }
  runNet(n);
  toast(t('You joined the game.'));
}

/** After a reload: picks the two-device game up again. */
async function resumeNet(): Promise<void> {
  const s = savedNet();
  if (!s) return;
  if (s.seat === 'host') {
    const st = await LocalGame.status().catch(() => null);
    if (!st?.running || st.key !== s.key || !st.port || !st.token) {
      localStorage.removeItem(NET_KEY);
      toast(t('The two-device game ended when the app closed.'));
      return;
    }
    const n = makeNet(new NetClient({ base: `http://127.0.0.1:${st.port}`, key: st.key }, st.token), 'host', WHITE);
    n.host = { addresses: st.addresses, port: st.port, addr: st.addresses[0] ?? '' };
    net = n;
  } else {
    net = makeNet(new NetClient({ base: s.base, key: s.key }, s.token), 'guest', BLACK);
  }
  const n = net;
  n.game = s.game ?? -1;
  try {
    netApply(await n.client.fetchState());
  } catch (e) {
    if (e instanceof NetError && e.status === 403) {
      leaveNet();
      toast(t('The two-device game has ended.'));
      return;
    }
  }
  runNet(n);
  renderHost();
}

async function openHostDialog(): Promise<void> {
  const n = net;
  if (!n?.host) return;
  const st = await LocalGame.status().catch(() => null);
  if (st?.addresses) {
    n.host.addresses = st.addresses;
    if (!st.addresses.includes(n.host.addr)) n.host.addr = st.addresses[0] ?? '';
  }
  const dlg = $('#host-dialog') as HTMLDialogElement;
  if (!dlg.open) dlg.showModal();
  renderHost();
}

function renderHost(): void {
  const n = net;
  ($('#btn-host') as HTMLButtonElement).hidden = !n?.host;
  const dlg = $('#host-dialog') as HTMLDialogElement;
  if (!n?.host || !dlg.open) return;
  const h = n.host;
  const qr = $('#host-qr');
  const url = h.addr ? joinUrl(h.addr, h.port, n.client.target.key) : '';
  if (qr.dataset.url !== url) {
    qr.innerHTML = url ? qrSvg(url, t('QR code to join the game')) : '';
    qr.dataset.url = url;
  }
  qr.hidden = !url;
  $('#host-url').textContent = url || t('Connect this phone to Wi-Fi or turn on its hotspot, then open this again.');
  const sel = $('#host-addr') as HTMLSelectElement;
  $('#host-addr-row').hidden = h.addresses.length < 2;
  const opts = h.addresses.map((a) => `<option value="${a}">${a}</option>`).join('');
  if (sel.innerHTML !== opts) sel.innerHTML = opts;
  sel.value = h.addr;
  const s = n.state;
  $('#host-status').textContent = !s?.guest
    ? t('Waiting for the other phone…')
    : s.online
      ? t('The other phone has joined.')
      : t('The other phone joined but is not answering.');
  ($('#btn-host-free') as HTMLButtonElement).hidden = !s?.guest;
}

/** A join link on this page (?join=…) or from the app's link (fanorona://join…). */
function setupJoining(): void {
  const page = targetFromPage(location);
  if (page) {
    const web = new URLSearchParams(location.search).get('web') === '1';
    const known = savedNet();
    const rejoin = known && known.base === page.base && known.key === page.key;
    // On an Android phone's browser, first offer the installed app (it opens only on a tap).
    if (/Android/i.test(navigator.userAgent) && !inAndroidApp() && !web && !rejoin) {
      ($('#btn-join-app') as HTMLAnchorElement).href = intentLink(page);
      const dlg = $('#join-dialog') as HTMLDialogElement;
      dlg.addEventListener('close', () => {
        if (dlg.returnValue === 'web') void joinGame(page);
      }, { once: true });
      dlg.showModal();
    } else if (rejoin) void resumeNet();
    else void joinGame(page);
    return;
  }
  if (!inAndroidApp()) return;
  void resumeNet();
  const fromLink = (url?: string | null) => {
    const tgt = url ? targetFromAppLink(url) : null;
    if (tgt) void joinGame(tgt);
  };
  void LocalGame.pendingJoin().then((r) => fromLink(r.url)).catch(() => {});
  void LocalGame.addListener('join', (e) => fromLink(e.url)).catch(() => {});
}

let toastTimer = 0;
function toast(msg: string): void {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2400);
}

init();
