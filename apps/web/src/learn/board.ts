/**
 * Small boards for the Learn page: diagrams to step through, and puzzles the reader plays.
 * Drawn with the same SVG classes and colours as the main board (style.css).
 */
import { t } from '../i18n';
import {
  applyMove, legalMoves, parseFen, parseLegal, parseSquare, toPointPath, withDefaults,
  type Move, type Position, type RuleOptions,
} from '@fanorona/rules';
import type { Diagram, Puzzle } from './content';

const S = 100;
const PAD = 70;
const NS = 'http://www.w3.org/2000/svg';

interface Shown {
  pos: Position;
  /** Path and captures of the move that led here. */
  path?: number[];
  captured?: number[];
  capturedColor?: number;
}

function geometry(pos: Position) {
  const { width: w, height: h } = pos.geo;
  const xy = (c: number): [number, number] => [PAD + (c % w) * S, PAD + (h - 1 - Math.floor(c / w)) * S];
  return { w, h, xy, W: (w - 1) * S + PAD * 2, H: (h - 1) * S + PAD * 2 };
}

const radius = (pos: Position) => (pos.variant === 'telo' ? 24 : pos.variant === 'dimy' ? 28 : 30);

function staticSvg(pos: Position): string {
  const { w, h, xy, W, H } = geometry(pos);
  const p: string[] = [];
  p.push(`<rect class="frame" x="2" y="2" width="${W - 4}" height="${H - 4}" rx="22"/>`);
  p.push(`<rect class="wood" x="10" y="10" width="${W - 20}" height="${H - 20}" rx="16" fill="url(#g-wood)"/>`);
  let lines = '';
  for (let c = 0; c < pos.geo.size; c++) {
    for (const d of [6, 8, 9, 7] as const) {
      const n = pos.geo.next[c * 10 + d];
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
  for (let f = 0; f < w; f++) p.push(`<text class="coord" x="${xy(f)[0]}" y="${H - 20}">${String.fromCharCode(97 + f)}</text>`);
  for (let r = 0; r < h; r++) p.push(`<text class="coord" x="${PAD - 46}" y="${xy(r * w)[1] + 8}">${r + 1}</text>`);
  return p.join('');
}

function stone(x: number, y: number, color: number, r: number, fresh: boolean, lifted = false): string {
  const dy = lifted ? -r * 0.18 : 0;
  const cls = color === 1 ? 'white' : 'black';
  return (
    `<ellipse class="shadow" cx="${x + 2}" cy="${y + r * 0.17}" rx="${r * 1.12}" ry="${r * 1.06}"/>` +
    `<circle class="stone ${cls}" cx="${x}" cy="${y + dy}" r="${r}"/>` +
    (fresh ? `<circle class="fresh ${cls}" cx="${x}" cy="${y + dy}" r="${r * 0.42}"/>` : '')
  );
}

/** Shared drawing for diagrams and puzzles. */
class BoardView {
  readonly svg: SVGSVGElement;
  private key = '';
  constructor(parent: HTMLElement, label: string) {
    this.svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
    this.svg.classList.add('lboard');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', label);
    parent.append(this.svg);
  }

  draw(s: Shown, extra: { marks?: number[]; selected?: number; dests?: number[]; capDests?: number[]; chain?: number[] } = {}): void {
    const { pos } = s;
    const { xy, W, H } = geometry(pos);
    const R = radius(pos);
    const key = `${pos.geo.width}x${pos.geo.height}`;
    if (key !== this.key) {
      this.key = key;
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      this.svg.dataset.variant = pos.variant;
      this.svg.innerHTML = `<g>${staticSvg(pos)}</g><g class="dyn"></g>`;
    }
    const parts: string[] = [];
    if (s.path) {
      for (const c of [s.path[0], s.path[s.path.length - 1]]) {
        const [x, y] = xy(c);
        parts.push(`<circle class="last-sq" cx="${x}" cy="${y}" r="${R * 1.3}"/>`);
      }
      if (s.path.length > 1) parts.push(`<polyline class="last-path" points="${s.path.map((c) => xy(c).join(',')).join(' ')}"/>`);
    }
    for (const c of s.captured ?? []) {
      const [x, y] = xy(c);
      parts.push(`<circle class="ghost ${s.capturedColor === 1 ? 'white' : 'black'}" cx="${x}" cy="${y}" r="${R * 0.85}"/>`);
    }
    if (extra.chain && extra.chain.length > 1) parts.push(`<polyline class="chain-path" points="${extra.chain.map((c) => xy(c).join(',')).join(' ')}"/>`);
    for (const c of extra.marks ?? []) {
      const [x, y] = xy(c);
      parts.push(`<circle class="lmark" cx="${x}" cy="${y}" r="${R + 12}"/>`);
    }
    const fresh = (c: number) => pos.variant === 'telo' && (pos.unmoved & (1 << c)) !== 0;
    for (let c = 0; c < pos.board.length; c++) {
      if (!pos.board[c] || c === extra.selected) continue;
      const [x, y] = xy(c);
      parts.push(stone(x, y, pos.board[c], R, fresh(c)));
    }
    if (extra.selected !== undefined && extra.selected >= 0 && pos.board[extra.selected]) {
      const [x, y] = xy(extra.selected);
      parts.push(stone(x, y, pos.board[extra.selected], R, fresh(extra.selected), true));
      parts.push(`<circle class="ring select" cx="${x}" cy="${y - R * 0.18}" r="${R + 6}"/>`);
    }
    for (const c of extra.dests ?? []) {
      const [x, y] = xy(c);
      const cap = extra.capDests?.includes(c);
      parts.push(`<circle class="dest ${cap ? 'capture' : ''}" cx="${x}" cy="${y}" r="${cap ? R * 0.85 : R * 0.42}"/>`);
    }
    (this.svg.querySelector('.dyn') as SVGGElement).innerHTML = parts.join('');
  }

  /** Point under a pointer event, or -1. */
  pointAt(e: MouseEvent, pos: Position): number {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const m = this.svg.getScreenCTM();
    if (!m) return -1;
    const { x, y } = pt.matrixTransform(m.inverse());
    const { xy } = geometry(pos);
    let best = -1;
    let bd = 50 * 50;
    for (let c = 0; c < pos.geo.size; c++) {
      const [cx, cy] = xy(c);
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Inline markup: **bold**, *italic*, `notation`. */
export function rich(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/`(.+?)`/g, '<code>$1</code>');
}

function sideName(pos: Position): string {
  return pos.turn === 1 ? t('White') : t('Black');
}

function label(pos: Position, move: string): string {
  return pos.turn === 1 ? `${pos.moveNumber}. ${move}` : `${pos.moveNumber}…${move}`;
}

/** A board to step through: start position, then each move with its comment. */
export function mountDiagram(parent: HTMLElement, d: Diagram): void {
  const opts = withDefaults(d.options);
  const fig = el('figure', 'ldiagram');
  parent.append(fig);
  const start = parseFen(d.fen);
  const view = new BoardView(fig, d.caption);
  const marks = (d.marks ?? []).map((m) => parseSquare(start.geo, m));
  const states: Shown[] = [{ pos: start }];
  const labels: string[] = [];
  for (const m of d.moves ?? []) {
    const prev = states[states.length - 1].pos;
    const mv = parseLegal(prev, opts, m) as Move;
    const r = applyMove(prev, mv, opts);
    labels.push(label(prev, m));
    states.push({ pos: r.position, path: r.path, captured: r.captured, capturedColor: prev.turn === 1 ? 2 : 1 });
  }
  const cap = el('figcaption');
  cap.innerHTML = rich(d.caption);
  fig.append(cap);
  if (!d.moves?.length) {
    view.draw(states[0], { marks });
    return;
  }
  let at = 0;
  const note = el('p', 'lnote');
  note.setAttribute('aria-live', 'polite');
  const moveList = el('ol', 'lmoves');
  labels.forEach((t, i) => {
    const li = el('li');
    const b = el('button', 'lmv', t);
    b.type = 'button';
    b.addEventListener('click', () => go(i + 1));
    li.append(b);
    moveList.append(li);
  });
  const nav = el('div', 'lnav');
  const mk = (txt: string, aria: string, f: () => void) => {
    const b = el('button', 'icon', txt);
    b.type = 'button';
    b.setAttribute('aria-label', aria);
    b.title = aria;
    b.addEventListener('click', f);
    nav.append(b);
    return b;
  };
  const bFirst = mk('⏮', t('Start'), () => go(0));
  const bPrev = mk('◀', t('Previous move'), () => go(at - 1));
  const counter = el('span', 'lcount');
  nav.append(counter);
  const bNext = mk('▶', t('Next move'), () => go(at + 1));
  const bLast = mk('⏭', t('Last move'), () => go(states.length - 1));
  fig.append(nav, note);
  if (labels.length > 3) fig.append(moveList);
  function go(i: number): void {
    at = Math.max(0, Math.min(states.length - 1, i));
    view.draw(states[at], { marks: at === 0 ? marks : [] });
    bFirst.disabled = bPrev.disabled = at === 0;
    bNext.disabled = bLast.disabled = at === states.length - 1;
    counter.textContent = at === 0 ? t('Start') : labels[at - 1];
    const txt = at === 0 ? d.startNote ?? t(labels.length === 1 ? '{side} to move. Press ▶ to play the move.' : '{side} to move. Press ▶ to play the moves.', { side: sideName(start) }) : d.notes?.[at - 1] || '';
    note.innerHTML = rich(txt);
    moveList.querySelectorAll('.lmv').forEach((b, k) => b.classList.toggle('on', k === at - 1));
  }
  view.svg.setAttribute('tabindex', '0');
  view.svg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
    else return;
    e.preventDefault();
  });
  go(0);
}

type MovePath = { move: Move; path: number[]; caps: (string | null)[]; text: string };

/** A puzzle: the reader plays the move on the board. */
export function mountPuzzle(parent: HTMLElement, pz: Puzzle, solved: boolean, onSolved: () => void): void {
  const opts: RuleOptions = withDefaults(pz.options);
  const start = parseFen(pz.fen);
  const box = el('figure', 'lpuzzle');
  parent.append(box);
  const head = el('div', 'lp-head');
  head.innerHTML = `<span class="lp-badge">${t('Your move')}</span><span class="lp-side ${start.turn === 1 ? 'w' : 'b'}">${t('{side} to play', { side: sideName(start) })}</span>`;
  const prompt = el('p', 'lp-prompt');
  prompt.innerHTML = rich(pz.prompt);
  box.append(head, prompt);
  const view = new BoardView(box, t('Puzzle: {prompt}', { prompt: pz.prompt }));
  const status = el('p', 'lp-status');
  status.setAttribute('aria-live', 'polite');
  const choose = el('div', 'choose');
  choose.hidden = true;
  const bA = el('button', 'cap-a', t('Approach'));
  const bW = el('button', 'cap-w', t('Withdrawal'));
  choose.append(bA, bW);
  const actions = el('div', 'lp-actions');
  const bStop = el('button', 'primary', t('End move'));
  bStop.hidden = true;
  const bRetry = el('button', '', t('Try again'));
  const bShow = el('button', '', t('Show the answer'));
  actions.append(bStop, bRetry, bShow);
  box.append(status, choose, actions);
  for (const b of [bA, bW, bStop, bRetry, bShow]) b.type = 'button';

  const all: MovePath[] = legalMoves(start, opts).map((m) => {
    const r = applyMove(start, m, opts);
    return { move: m, path: r.path, caps: m.type === 'move' ? m.steps.map((s) => s.cap) : [], text: toPointPath(start, m) };
  });
  let path: number[] = [];
  let caps: (string | null)[] = [];
  let pendingCap = false;
  let done = false;

  const candidates = () =>
    all.filter((c) => c.move.type === 'move' && path.every((p, i) => c.path[i] === p) && caps.every((k, i) => c.caps[i] === k));

  function partialShown(): Shown {
    if (path.length < 2) return { pos: start };
    // Play the chosen steps so far, using any candidate that matches (all agree on these steps).
    const c = candidates()[0] ?? all.find((x) => path.every((p, i) => x.path[i] === p));
    if (!c || c.move.type !== 'move') return { pos: start };
    const steps = c.move.steps.slice(0, path.length - 1);
    const r = applyMove(start, { type: 'move', from: c.move.from, steps }, opts);
    return { pos: r.position, captured: r.captured, capturedColor: start.turn === 1 ? 2 : 1 };
  }

  function redraw(): void {
    if (done) return;
    const shown = partialShown();
    const sel = path.length ? path[path.length - 1] : -1;
    const n = path.length;
    const cands = pendingCap ? [] : candidates();
    const next = n ? [...new Set(cands.filter((c) => c.path.length > n).map((c) => c.path[n]))] : [];
    const capNext = next.filter((p) => cands.some((c) => c.path[n] === p && c.caps[n - 1] != null));
    let dests = next;
    if (!n && all.some((c) => c.move.type === 'drop')) dests = all.filter((c) => c.move.type === 'drop').map((c) => c.path[0]);
    view.draw(shown, { selected: sel, dests, capDests: capNext, chain: path.length > 1 ? path : undefined });
    bStop.hidden = !(n > 1 && !pendingCap && cands.some((c) => c.path.length === n));
  }

  function finish(m: MovePath): void {
    const ok = pz.accept.includes(m.text);
    const r = applyMove(start, m.move, opts);
    done = true;
    choose.hidden = true;
    bStop.hidden = true;
    bRetry.hidden = false;
    view.draw({ pos: r.position, path: r.path, captured: r.captured, capturedColor: start.turn === 1 ? 2 : 1 });
    if (ok) {
      box.classList.add('solved');
      box.classList.remove('wrong');
      status.innerHTML = `<b>✓ ${rich(m.text)}</b>. ${rich(pz.success)}`;
      bShow.hidden = true;
      bRetry.textContent = t('Play again');
      onSolved();
      if (pz.then?.length) playThen(r.position);
    } else {
      box.classList.add('wrong');
      status.innerHTML = `${t('{move} is not it.', { move: `<b>${rich(m.text)}</b>` })} ${rich(pz.hint)}`;
      bRetry.textContent = t('Try again');
    }
  }

  function playThen(after: Position): void {
    let pos = after;
    const seq = pz.then ?? [];
    let i = 0;
    const step = () => {
      if (i >= seq.length) {
        if (pz.thenNote) status.innerHTML += ` <span class="lp-then">${rich(pz.thenNote)}</span>`;
        return;
      }
      const mv = parseLegal(pos, opts, seq[i])!;
      const r = applyMove(pos, mv, opts);
      view.draw({ pos: r.position, path: r.path, captured: r.captured, capturedColor: pos.turn === 1 ? 2 : 1 });
      pos = r.position;
      i++;
      setTimeout(step, 900);
    };
    setTimeout(step, 900);
  }

  function reset(): void {
    path = [];
    caps = [];
    pendingCap = false;
    done = false;
    box.classList.remove('wrong');
    choose.hidden = true;
    bShow.hidden = false;
    bRetry.hidden = true;
    status.textContent = '';
    redraw();
  }

  function settle(): void {
    const n = path.length;
    const cands = candidates();
    const kinds = new Set(cands.filter((c) => c.path.length >= n).map((c) => c.caps[n - 2]));
    if (n > 1 && caps.length < n - 1) {
      if (kinds.size > 1) {
        pendingCap = true;
        choose.hidden = false;
        status.textContent = t('This step can capture two ways. Choose:');
        redraw();
        return;
      }
      caps.push([...kinds][0] ?? null);
    }
    pendingCap = false;
    choose.hidden = true;
    status.textContent = '';
    const now = candidates();
    const exact = now.filter((c) => c.path.length === n);
    const longer = now.filter((c) => c.path.length > n);
    if (exact.length && !longer.length) return finish(exact[0]);
    if (exact.length && longer.length) status.textContent = t('Continue the chain, or end the move here.');
    redraw();
  }

  function click(c: number): void {
    if (done || pendingCap || c < 0) return;
    const drop = all.find((x) => x.move.type === 'drop' && x.path[0] === c);
    if (drop && !path.length) return finish(drop);
    if (!path.length || (path.length === 1 && start.board[c] === start.turn)) {
      if (path[0] === c) { path = []; redraw(); return; }
      if (all.some((x) => x.move.type === 'move' && x.path[0] === c)) {
        path = [c];
        caps = [];
        status.textContent = '';
      } else if (start.board[c] === start.turn) {
        status.textContent = all.length && all[0].caps.some((k) => k) ? t('That stone cannot capture, and capturing is compulsory.') : t('That stone cannot move.');
      }
      redraw();
      return;
    }
    const n = path.length;
    if (candidates().some((x) => x.path.length > n && x.path[n] === c)) {
      path.push(c);
      settle();
    }
  }

  view.svg.addEventListener('click', (e) => click(view.pointAt(e, start)));
  bA.addEventListener('click', () => { caps.push('A'); settle(); });
  bW.addEventListener('click', () => { caps.push('W'); settle(); });
  bStop.addEventListener('click', () => {
    const exact = candidates().filter((c) => c.path.length === path.length);
    if (exact.length) finish(exact[0]);
  });
  bRetry.addEventListener('click', reset);
  bShow.addEventListener('click', () => {
    const m = all.find((x) => x.text === pz.accept[0]);
    if (m) finish(m);
  });
  reset();
  if (solved) box.classList.add('was-solved');
}
