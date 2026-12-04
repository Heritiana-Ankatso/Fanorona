import './style.css';
import {
  applyMove, BLACK, countStones, DEFAULT_OPTIONS, Game, isTeloRow, mustCapture, other, parseLegal,
  positionKey, squareName, toFen, velaPhase1, velaThreshold, WHITE, withDefaults,
  type Color, type Dir, type GameResult, type Move, type PlayedMove, type Position, type RuleOptions, type Step, type Variant,
} from '@fanorona/rules';
import { LEVEL_NAMES, levelName } from './levels';
import { cancelSearch, requestMove } from './engine-client';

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
let game = new Game({ variant: settings.variant, options: settings.options });
/** Move being built by a human: chosen stone and the steps taken so far. */
let partial: { from: number; steps: Step[] } | null = null;
/** Destination chosen where both approach and withdrawal capture; waiting for the choice. */
let pendingDir: Dir | null = null;
/** Position shown while the computer's move is animated step by step. */
let animPos: Position | null = null;
let animCaptured: number[] = [];
let thinking = false;
let searchToken = 0;

// ---------------------------------------------------------------- persistence

function save(): void {
  try {
    const data: Saved = {
      settings,
      vela: game.start.vela,
      moves: game.history.map((m) => m.stored),
      ended: gameEndedManually,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable: nothing to do */
  }
}

let gameEndedManually: GameResult | null = null;

function load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Saved;
    settings = { ...settings, ...data.settings, options: withDefaults(data.settings.options) };
    game = new Game({ variant: settings.variant, options: settings.options, vela: data.vela || undefined });
    for (const t of data.moves) {
      const m = parseLegal(game.position, game.options, t);
      if (!m) break;
      game.play(m);
    }
    if (data.ended) {
      gameEndedManually = data.ended;
      game.finish(data.ended);
    }
  } catch {
    game = new Game({ variant: settings.variant, options: settings.options });
  }
}

// ---------------------------------------------------------------- helpers

const apply = (m: Move) => applyMove(game.position, m, game.options);
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const colorName = (c: Color) => (c === WHITE ? 'White' : 'Black');

function playerName(c: Color): string {
  if (settings.mode === 'local') return colorName(c);
  return c === settings.humanColor ? `You (${colorName(c)})` : `Computer (${colorName(c)})`;
}

function humanToMove(): boolean {
  if (game.result || thinking || animPos) return false;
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

// ---------------------------------------------------------------- playing moves

function commit(move: Move): PlayedMove {
  const pm = game.play(move);
  partial = null;
  pendingDir = null;
  lastMove = pm;
  save();
  return pm;
}

let lastMove: PlayedMove | null = null;

function addStep(step: Step): void {
  if (!partial) return;
  partial = { from: partial.from, steps: [...partial.steps, step] };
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
    showResult();
    return;
  }
  maybeComputerMove();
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
  const wait = Math.max(0, 450 - (performance.now() - started));
  await new Promise((r) => setTimeout(r, wait));
  if (token !== searchToken) return;
  thinking = false;
  const move = res && parseLegal(game.position, game.options, res.move);
  if (!move) {
    render();
    return;
  }
  await animate(move);
  if (token !== searchToken) return;
  commit(move);
  afterMove();
}

async function animate(move: Move): Promise<void> {
  if (move.type !== 'move' || move.steps.length < 1) return;
  for (let k = 1; k <= move.steps.length; k++) {
    const r = apply({ type: 'move', from: move.from, steps: move.steps.slice(0, k) });
    animPos = r.position;
    animCaptured = r.captured;
    render();
    await new Promise((res) => setTimeout(res, 420));
  }
  animPos = null;
  animCaptured = [];
}

// ---------------------------------------------------------------- board clicks

function onPointClick(cell: number): void {
  if (!humanToMove()) return;
  const pos = game.position;
  const legal = game.legalMoves();

  // Telo placement.
  if (legal.some((m) => m.type === 'drop')) {
    const m = legal.find((x) => x.type === 'drop' && x.to === cell);
    if (m) {
      commit(m);
      afterMove();
    }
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
  } else if (!inChain) {
    partial = null;
  }
  render();
}

// ---------------------------------------------------------------- rendering

const S = 100;
const PAD = 86;

function render(): void {
  renderBoard();
  renderPanel();
}

function renderBoard(): void {
  const pos = animPos ?? (partialMove() ? apply(partialMove()!).position : game.position);
  const { width: w, height: h, next } = pos.geo;
  const flip = settings.flipped;
  const xy = (c: number): [number, number] => {
    const f = c % w;
    const r = (c - f) / w;
    return [PAD + (flip ? w - 1 - f : f) * S, PAD + (flip ? r : h - 1 - r) * S];
  };
  const W = (w - 1) * S + PAD * 2;
  const H = (h - 1) * S + PAD * 2;
  const parts: string[] = [];

  parts.push(`<rect class="board-bg" x="8" y="8" width="${W - 16}" height="${H - 16}" rx="22"/>`);

  // Lines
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
  parts.push(`<path class="lines" d="${lines}"/>`);

  // Coordinates
  for (let f = 0; f < w; f++) {
    const [x] = xy(f);
    parts.push(`<text class="coord" x="${x}" y="${H - 18}">${String.fromCharCode(97 + f)}</text>`);
  }
  for (let r = 0; r < h; r++) {
    const [, y] = xy(r * w);
    parts.push(`<text class="coord" x="${PAD - 58}" y="${y + 8}">${r + 1}</text>`);
  }

  // Last move path and captured ghosts
  const showLast = !partial && !animPos && lastMove && lastMove === game.history[game.history.length - 1];
  if (showLast && lastMove) {
    const pts = lastMove.path.map(xy);
    if (pts.length > 1) parts.push(`<polyline class="last-path" points="${pts.map((p) => p.join(',')).join(' ')}"/>`);
    else parts.push(`<circle class="last-drop" cx="${pts[0][0]}" cy="${pts[0][1]}" r="44"/>`);
    for (const c of lastMove.captured) {
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost ${lastMove.before.turn === WHITE ? 'black' : 'white'}" cx="${x}" cy="${y}" r="30"/>`);
    }
  }
  if (animPos) {
    for (const c of animCaptured) {
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost fading ${animPos.turn === WHITE ? 'white' : 'black'}" cx="${x}" cy="${y}" r="34"/>`);
    }
  }
  if (partial && partial.steps.length) {
    const p = apply(partialMove()!);
    parts.push(`<polyline class="chain-path" points="${p.path.map((c) => xy(c).join(',')).join(' ')}"/>`);
    for (const c of p.captured) {
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost ${game.position.turn === WHITE ? 'black' : 'white'}" cx="${x}" cy="${y}" r="30"/>`);
    }
  }

  // Highlights for the human's move
  const human = humanToMove();
  const movable = human && !partial && mustCapture(game.position, game.options) ? movableStones() : new Set<number>();
  const ns = human ? nextSteps() : { steps: [], canStop: false };
  const aLine = pendingDir !== null ? capturedIf({ dir: pendingDir, cap: 'A' }) : [];
  const wLine = pendingDir !== null ? capturedIf({ dir: pendingDir, cap: 'W' }) : [];

  // Stones
  for (let c = 0; c < pos.board.length; c++) {
    const v = pos.board[c];
    if (!v) continue;
    const [x, y] = xy(c);
    const cls = ['stone', v === WHITE ? 'white' : 'black'];
    if (movable.has(c)) cls.push('movable');
    if (partial && c === currentPoint()) cls.push('selected');
    if (aLine.includes(c)) cls.push('target-a');
    if (wLine.includes(c)) cls.push('target-w');
    parts.push(`<circle class="${cls.join(' ')}" cx="${x}" cy="${y}" r="34"/>`);
  }

  // Destinations
  if (human) {
    for (const s of ns.steps) {
      const [x, y] = xy(s.to);
      const capture = s.caps.some((c) => c);
      parts.push(`<circle class="dest ${capture ? 'capture' : ''} ${pendingDir === s.dir ? 'chosen' : ''}" cx="${x}" cy="${y}" r="${capture ? 16 : 13}"/>`);
    }
    if (game.legalMoves().some((m) => m.type === 'drop')) {
      for (const m of game.legalMoves()) {
        if (m.type !== 'drop') continue;
        const [x, y] = xy(m.to);
        parts.push(`<circle class="dest" cx="${x}" cy="${y}" r="11"/>`);
      }
    }
  }

  // Hit targets, labelled for screen readers
  for (let c = 0; c < pos.geo.size; c++) {
    const [x, y] = xy(c);
    const v = pos.board[c];
    const label = `${squareName(pos.geo, c)}${v ? `, ${v === WHITE ? 'white' : 'black'} stone` : ''}`;
    parts.push(`<circle class="hit" data-cell="${c}" cx="${x}" cy="${y}" r="48" role="button" aria-label="${label}"/>`);
  }

  const svg = $('#board') as unknown as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.dataset.variant = pos.variant;
  svg.innerHTML = parts.join('');
}

function statusText(): string {
  const r = game.result;
  if (r) return resultText(r);
  const pos = game.position;
  const who = playerName(pos.turn);
  if (thinking || animPos) return `${who} is thinking…`;
  if (pendingDir !== null) return 'Both captures are possible here. Choose approach or withdrawal.';
  if (partial && partial.steps.length) {
    const { steps, canStop } = nextSteps();
    if (steps.length && canStop) return 'You can keep capturing with this stone, or end your move.';
    if (steps.length) return 'Keep capturing with this stone.';
  }
  const legal = game.legalMoves();
  if (legal.some((m) => m.type === 'drop')) {
    const left = 3 - countStones(pos, pos.turn);
    return `${who} to place a stone (${left} left).`;
  }
  if (velaPhase1(pos, game.options)) {
    const n = velaThreshold(pos, game.options);
    if (game.options.velaStyle === 'smith') {
      return pos.turn === pos.vela
        ? `${who} to move. Vela: no capturing, and you must leave the opponent a capture.`
        : `${who} to capture. Vela: one stone per move.`;
    }
    if (pos.turn === pos.vela) {
      const leave = game.options.velaMustLeaveCapture ? ', and leave the opponent a capture' : '';
      return `${who} to move. Vela: no capturing until you are down to ${n} stones${leave}.`;
    }
  }
  if (mustCapture(pos, game.options)) return `${who} to move. A capture is available, so you must capture.`;
  return `${who} to move.`;
}

const REASONS: Record<GameResult['reason'], string> = {
  'all-captured': 'by capturing every enemy stone',
  blockade: 'by blockade: the other side cannot move',
  'three-in-a-row': 'with three in a row',
  repetition: 'by threefold repetition',
  'no-capture-limit': 'after 50 moves each without a capture',
  agreement: 'by agreement',
  resignation: 'by resignation',
};

function resultText(r: GameResult): string {
  if (r.winner === 0) return `Draw ${REASONS[r.reason]}.`;
  const name = playerName(r.winner);
  return `${name} ${settings.mode === 'computer' && r.winner === settings.humanColor ? 'win' : 'wins'} ${REASONS[r.reason]}.`;
}

function renderPanel(): void {
  $('#game-title').textContent = `${VARIANT_NAMES[game.start.variant]}${game.start.vela ? ' · vela game' : ''}`;
  const opp = settings.mode === 'computer' ? `Computer: level ${settings.level}, ${levelName(settings.level)}` : 'Two players';
  $('#game-sub').textContent = `${VARIANT_SIZES[game.start.variant]} · ${opp}`;
  $('#status').textContent = statusText();
  $('#status').classList.toggle('thinking', thinking || !!animPos);

  const pos = game.position;
  if (isTeloRow(pos, game.options)) {
    $('#score').textContent = '';
  } else {
    const startW = countStones(game.start, WHITE);
    const startB = countStones(game.start, BLACK);
    $('#score').innerHTML =
      `<span class="chip white"></span> ${countStones(pos, WHITE)}<span class="muted"> (took ${startB - countStones(pos, BLACK)})</span>` +
      `<span class="sep"></span><span class="chip black"></span> ${countStones(pos, BLACK)}<span class="muted"> (took ${startW - countStones(pos, WHITE)})</span>`;
  }

  const human = humanToMove();
  const { canStop } = human ? nextSteps() : { canStop: false };
  const choose = $('#choose');
  choose.hidden = pendingDir === null;
  if (pendingDir !== null) {
    $('#btn-approach').textContent = `Approach (takes ${capturedIf({ dir: pendingDir, cap: 'A' }).length})`;
    $('#btn-withdraw').textContent = `Withdrawal (takes ${capturedIf({ dir: pendingDir, cap: 'W' }).length})`;
  }
  const end = $('#btn-end') as HTMLButtonElement;
  end.hidden = !(partial && partial.steps.length && canStop);
  ($('#btn-undo') as HTMLButtonElement).disabled = !game.history.length && !(partial && partial.steps.length);

  // Move list in point path notation, numbered as in the spec's records.
  const list = $('#moves');
  const rows: string[] = [];
  let row = '';
  game.history.forEach((pm, i) => {
    const white = pm.before.turn === WHITE;
    if (white || i === 0) {
      if (row) rows.push(row + '</li>');
      row = `<li><span class="num">${pm.before.moveNumber}.</span>`;
      if (!white) row += '<span class="mv">…</span>';
    }
    const isLast = i === game.history.length - 1;
    row += `<span class="mv${isLast ? ' last' : ''}" title="Stored as ${pm.stored}">${pm.pointPath}</span>`;
  });
  if (row) rows.push(row + '</li>');
  list.innerHTML = rows.join('') || '<li class="empty">No moves yet.</li>';
  list.scrollTop = list.scrollHeight;
}

// ---------------------------------------------------------------- dialogs

function showResult(): void {
  const r = game.result;
  if (!r) return;
  const dlg = $('#result-dialog') as HTMLDialogElement;
  $('#result-text').textContent = resultText(r);
  // Vela: offered after a decisive game of tsivy or dimy (spec section 9).
  const vela = $('#btn-vela') as HTMLButtonElement;
  vela.hidden = !(r.winner && game.start.variant !== 'telo' && !game.start.vela);
  setTimeout(() => dlg.showModal(), 500);
}

function startVela(): void {
  const r = game.result;
  if (!r || !r.winner) return;
  // The previous loser plays White and moves first; the previous winner gives the vela with Black.
  const loser = other(r.winner);
  if (settings.mode === 'computer') settings.humanColor = settings.humanColor === loser ? WHITE : BLACK;
  newGame(BLACK);
}

function newGame(vela?: Color): void {
  cancelSearch();
  searchToken++;
  thinking = false;
  animPos = null;
  partial = null;
  pendingDir = null;
  lastMove = null;
  gameEndedManually = null;
  game = new Game({ variant: settings.variant, options: settings.options, vela });
  settings.flipped = settings.mode === 'computer' && settings.humanColor === BLACK;
  save();
  render();
  maybeComputerMove();
}

function undo(): void {
  if (partial && partial.steps.length) {
    partial = { from: partial.from, steps: partial.steps.slice(0, -1) };
    pendingDir = null;
    render();
    return;
  }
  cancelSearch();
  searchToken++;
  thinking = false;
  animPos = null;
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

function openNewGameDialog(): void {
  const f = $('#new-form') as HTMLFormElement;
  const o = settings.options;
  (f.elements.namedItem('variant') as RadioNodeList).value = settings.variant;
  (f.elements.namedItem('mode') as RadioNodeList).value = settings.mode;
  (f.elements.namedItem('level') as HTMLSelectElement).value = String(settings.level);
  (f.elements.namedItem('color') as HTMLSelectElement).value = settings.humanColor === WHITE ? 'w' : 'b';
  (f.elements.namedItem('openingSingleStep') as HTMLInputElement).checked = o.openingSingleStep;
  (f.elements.namedItem('blockade') as HTMLSelectElement).value = o.blockadeLoses ? 'loses' : 'draw';
  (f.elements.namedItem('repetition') as HTMLInputElement).checked = o.repetitionDraw > 0;
  (f.elements.namedItem('noCapture') as HTMLInputElement).value = String(o.noCaptureLimit / 2);
  (f.elements.namedItem('velaStyle') as HTMLSelectElement).value = o.velaStyle;
  (f.elements.namedItem('velaThresholdTsivy') as HTMLInputElement).value = String(o.velaThresholdTsivy);
  (f.elements.namedItem('velaThresholdDimy') as HTMLInputElement).value = String(o.velaThresholdDimy);
  (f.elements.namedItem('velaMustLeaveCapture') as HTMLInputElement).checked = o.velaMustLeaveCapture;
  (f.elements.namedItem('teloNoCenterOpening') as HTMLInputElement).checked = o.teloNoCenterOpening;
  syncForm();
  ($('#new-dialog') as HTMLDialogElement).showModal();
}

function syncForm(): void {
  const f = $('#new-form') as HTMLFormElement;
  const mode = (f.elements.namedItem('mode') as RadioNodeList).value;
  $('#computer-opts').hidden = mode !== 'computer';
  const changed = optionsFromForm(f);
  const differs = (Object.keys(DEFAULT_OPTIONS) as (keyof RuleOptions)[]).some((k) => changed[k] !== DEFAULT_OPTIONS[k]);
  $('#rules-badge').textContent = differs ? 'changed' : 'agreed rules';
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
    blockadeLoses: val('blockade') === 'loses',
    repetitionDraw: checked('repetition') ? 3 : 0,
    noCaptureLimit: nc * 2,
    velaStyle: val('velaStyle') as RuleOptions['velaStyle'],
    velaThresholdTsivy: count('velaThresholdTsivy', DEFAULT_OPTIONS.velaThresholdTsivy),
    velaThresholdDimy: count('velaThresholdDimy', DEFAULT_OPTIONS.velaThresholdDimy),
    velaMustLeaveCapture: checked('velaMustLeaveCapture'),
    teloNoCenterOpening: checked('teloNoCenterOpening'),
  });
}

function applyNewGameForm(): void {
  const f = $('#new-form') as HTMLFormElement;
  const val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement | RadioNodeList).value;
  settings.variant = val('variant') as Variant;
  settings.mode = val('mode') as Mode;
  settings.level = Number(val('level'));
  const c = val('color');
  settings.humanColor = c === 'r' ? (Math.random() < 0.5 ? WHITE : BLACK) : c === 'b' ? BLACK : WHITE;
  settings.options = optionsFromForm(f);
  newGame();
}

// ---------------------------------------------------------------- wiring

function init(): void {
  const levelSel = $('#new-form').querySelector('select[name=level]') as HTMLSelectElement;
  levelSel.innerHTML = LEVEL_NAMES.map((n, i) => `<option value="${i + 1}">${i + 1}. ${n}</option>`).join('');

  load();
  if (game.history.length) lastMove = game.history[game.history.length - 1];

  $('#board').addEventListener('click', (e) => {
    const t = (e.target as Element).closest('[data-cell]') as SVGElement | null;
    if (t) onPointClick(Number(t.dataset.cell));
  });
  $('#btn-end').addEventListener('click', endMove);
  $('#btn-approach').addEventListener('click', () => pendingDir !== null && addStep({ dir: pendingDir, cap: 'A' }));
  $('#btn-withdraw').addEventListener('click', () => pendingDir !== null && addStep({ dir: pendingDir, cap: 'W' }));
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-new').addEventListener('click', openNewGameDialog);
  $('#btn-flip').addEventListener('click', () => {
    settings.flipped = !settings.flipped;
    save();
    render();
  });
  $('#btn-copy').addEventListener('click', async () => {
    const opp = settings.mode === 'computer' ? `Computer level ${settings.level}` : 'Player';
    const tags = settings.mode === 'computer'
      ? { White: settings.humanColor === WHITE ? 'You' : opp, Black: settings.humanColor === BLACK ? 'You' : opp }
      : { White: 'Player 1', Black: 'Player 2' };
    const text = game.toRecord({ Date: new Date().toISOString().slice(0, 10).replace(/-/g, '.'), ...tags });
    try {
      await navigator.clipboard.writeText(text);
      toast('Game record copied.');
    } catch {
      toast('Could not copy. Your browser blocked the clipboard.');
    }
  });
  $('#btn-resign').addEventListener('click', () => {
    if (game.result) return;
    const loser = settings.mode === 'computer' ? settings.humanColor : game.position.turn;
    gameEndedManually = { winner: other(loser), reason: 'resignation' };
    game.finish(gameEndedManually);
    cancelSearch();
    searchToken++;
    thinking = false;
    save();
    render();
    showResult();
  });
  $('#btn-draw').addEventListener('click', () => {
    if (game.result) return;
    gameEndedManually = { winner: 0, reason: 'agreement' };
    game.finish(gameEndedManually);
    cancelSearch();
    searchToken++;
    thinking = false;
    save();
    render();
    showResult();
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

  const result = $('#result-dialog') as HTMLDialogElement;
  $('#btn-vela').addEventListener('click', () => {
    result.close();
    startVela();
  });
  $('#btn-again').addEventListener('click', () => {
    result.close();
    newGame();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).closest('dialog')) return;
    if (e.key === 'Enter') endMove();
    if (e.key === 'Escape' && !(partial && partial.steps.length)) {
      partial = null;
      pendingDir = null;
      render();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
  });

  render();
  maybeComputerMove();

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

let toastTimer = 0;
function toast(msg: string): void {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2200);
}

init();
