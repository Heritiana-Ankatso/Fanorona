import { describe, expect, it } from 'vitest';
import {
  applyMove, Game, legalMoves, parseFen, parseLegal, parseSquare, perft, START_FEN, startFen,
  toFen, toPointPath, positionKey, toStored, withDefaults, isStrong, geometryFor, squareName, type Move,
} from '../src/index.js';

const opts = withDefaults();
const sq = (pos: ReturnType<typeof parseFen>, n: string) => parseSquare(pos.geo, n);
const firstSteps = (moves: Move[]) =>
  new Set(moves.map((m) => (m.type === 'move' ? `${m.from}:${m.steps[0].dir}${m.steps[0].cap}` : 'drop')));
const names = (pos: ReturnType<typeof parseFen>, cells: number[]) => cells.map((c) => squareName(pos.geo, c)).sort();

describe('board', () => {
  it('marks strong points as in the spec', () => {
    const g = geometryFor('tsivy');
    for (const n of ['a1', 'e3', 'i5', 'c1']) expect(isStrong(g, parseSquare(g, n))).toBe(true);
    for (const n of ['b1', 'e2', 'd3']) expect(isStrong(g, parseSquare(g, n))).toBe(false);
  });
  it('round-trips FEN for every start position', () => {
    for (const f of Object.values(START_FEN)) expect(toFen(parseFen(f))).toBe(f);
  });
});

describe('Fanoron-tsivy opening', () => {
  const pos = parseFen(START_FEN.tsivy);
  it('has exactly five legal first steps, all captures', () => {
    const moves = legalMoves(pos, opts);
    expect(firstSteps(moves).size).toBe(5);
    expect(moves.every((m) => m.type === 'move' && m.steps.every((s) => s.cap))).toBe(true);
  });
  it('f2-e3 by approach captures d4 and c5, written f2 7A', () => {
    const m = parseLegal(pos, opts, 'f2-e3A')!;
    expect(toStored(pos, m)).toBe('f2 7A');
    const r = applyMove(pos, m);
    expect(names(pos, r.captured)).toEqual(['c5', 'd4']);
  });
  it('d3-e3 can capture either way', () => {
    const a = applyMove(pos, parseLegal(pos, opts, 'd3 6A')!);
    const w = applyMove(pos, parseLegal(pos, opts, 'd3 6W')!);
    expect(names(pos, a.captured)).toEqual(['f3']);
    expect(names(pos, w.captured)).toEqual(['c3']);
  });
  it('rejects a paika when a capture exists', () => {
    expect(parseLegal(pos, opts, 'e2 8')).toBeNull(); // the paika is illegal; only the capture e2 8A is
    expect(parseLegal(pos, opts, 'e2-e3A')).not.toBeNull();
  });
});

describe('Fanoron-dimy opening', () => {
  const pos = parseFen(START_FEN.dimy);
  it('has the five first steps listed in the spec', () => {
    const moves = legalMoves(pos, opts);
    expect(firstSteps(moves).size).toBe(5);
    const cap = (t: string) => names(pos, applyMove(pos, parseLegal(pos, opts, t)!).captured);
    expect(cap('b3-c3A')).toEqual(['d3']);
    expect(cap('b3-c3W')).toEqual(['a3']);
    expect(cap('b2-c3A')).toEqual(['d4', 'e5']);
    expect(cap('c2-c3A')).toEqual(['c4', 'c5']);
    expect(cap('d2-c3A')).toEqual(['a5', 'b4']);
  });
});

describe('capture chains', () => {
  // White stone on e3; black stones placed so e3 can capture repeatedly.
  it('forbids two consecutive steps in the same direction (D1)', () => {
    // f4-e4 by withdrawal (takes g4), then e4-d4 by approach (would take c4): illegal.
    const pos = parseFen('9/2B2WB2/9/9/9 w 0 5 -');
    // Board rank 4: c4 B, f4 W, g4 B
    const moves = legalMoves(pos, opts).map((m) => toPointPath(pos, m));
    expect(moves).toContain('f4-e4W');
    expect(moves).not.toContain('f4-e4W-d4A');
  });
  it('treats every stopping point as its own move (D3) and can require continuing', () => {
    // White b2 (strong? b2: f=1,r=1 -> even, strong). Black d2 and c4.
    const fen = '9/2B6/9/1W1B5/9 w 0 5 -';
    const pos = parseFen(fen);
    const free = legalMoves(pos, opts).map((m) => toPointPath(pos, m));
    expect(free).toContain('b2-c2A');
    expect(free).toContain('b2-c2A-c3A');
    const forced = legalMoves(pos, withDefaults({ compulsoryContinuation: true })).map((m) => toPointPath(pos, m));
    expect(forced).not.toContain('b2-c2A');
    expect(forced).toContain('b2-c2A-c3A');
    expect(toStored(pos, parseLegal(pos, opts, 'b2-c2A-c3A')!)).toBe('b2 6A8A');
  });
  it('forbids revisiting a point', () => {
    const pos = parseFen('9/2B6/9/1W1B5/9 w 0 5 -');
    for (const m of legalMoves(pos, opts)) {
      if (m.type !== 'move') continue;
      const path = applyMove(pos, m).path;
      expect(new Set(path).size).toBe(path.length);
    }
  });
  it('opening-single-step flag stops the first move after one step (D2)', () => {
    const pos = parseFen('9/2B6/9/1W1B5/9 w 0 1 o');
    expect(legalMoves(pos, opts).every((m) => m.type === 'move' && m.steps.length === 1)).toBe(true);
  });
});

describe('game end', () => {
  it('a player who captures the last stone wins', () => {
    const g = new Game({ fen: '9/9/9/1W1B5/9 w 0 5 -' });
    g.play(parseLegal(g.position, g.options, 'b2-c2A')!);
    expect(g.result).toEqual({ winner: 1, reason: 'all-captured' });
  });
  it('threefold repetition draws (D5)', () => {
    const g = new Game({ fen: 'B8/9/9/9/8W w 0 10 -' });
    const seq = ['i1-h1', 'a5-b5', 'h1-i1', 'b5-a5', 'i1-h1', 'a5-b5', 'h1-i1', 'b5-a5'];
    for (const t of seq) {
      expect(g.result).toBeNull();
      g.play(parseLegal(g.position, g.options, t)!);
    }
    expect(g.result).toEqual({ winner: 0, reason: 'repetition' });
  });
  it('no-capture limit draws (D5)', () => {
    const g = new Game({ fen: 'B8/9/9/9/8W w 99 60 -' });
    g.play(parseLegal(g.position, g.options, 'i1-h1')!);
    expect(g.result).toEqual({ winner: 0, reason: 'no-capture-limit' });
  });
  it('writes a game record in direction notation', () => {
    const g = new Game({ variant: 'tsivy' });
    g.play(parseLegal(g.position, g.options, 'f2-e3A')!);
    expect(g.toRecord()).toContain('1. f2 7A');
    expect(g.toRecord()).toContain('[Variant "sivy"]');
  });
});

describe('Fanoron-telo (three in a row, D8 default)', () => {
  it('starts with 9 placements; a line of placed stones does not win yet', () => {
    const g = new Game({ variant: 'telo' });
    expect(g.legalMoves().length).toBe(9);
    for (const t of ['@a1', '@a3', '@b2', '@b3', '@c3']) g.play(parseLegal(g.position, g.options, t)!);
    expect(g.result).toBeNull();
    expect(toFen(g.position).split(' ')[0]).toBe('bbw/1w1/w2');
  });
  it('wins with three in a row once all three stones have moved', () => {
    const g = new Game({ fen: 'WBB/1W1/BW1 w 0 5 -' });
    g.play(parseLegal(g.position, g.options, 'b1-c1')!);
    expect(g.result).toEqual({ winner: 1, reason: 'three-in-a-row' });
    const h = new Game({ fen: 'wBB/1W1/BW1 w 0 5 -' });
    h.play(parseLegal(h.position, h.options, 'b1-c1')!);
    expect(h.result).toBeNull();
    expect(toFen(h.position)).toBe('wBB/1W1/B1W b 1 5 -');
    const old = new Game({ fen: 'wBB/1W1/BW1 w 0 5 -', options: { teloLineNeedsMoved: false } });
    old.play(parseLegal(old.position, old.options, 'b1-c1')!);
    expect(old.result).toEqual({ winner: 1, reason: 'three-in-a-row' });
  });
  it('round-trips unmoved stones in FEN and counts them for repetition', () => {
    expect(toFen(parseFen('w1b/3/3 w 0 2 -'))).toBe('w1b/3/3 w 0 2 -');
    expect(positionKey(parseFen('w1b/3/3 w 0 2 -'))).not.toBe(positionKey(parseFen('W1B/3/3 w 0 2 -')));
  });
  it('lets a blocked player lose, draw or win, as teloBlockade says', () => {
    const fen = 'w2/BW1/BBW b 0 240 -';
    expect(new Game({ fen }).result).toEqual({ winner: 1, reason: 'blockade' });
    expect(new Game({ fen, options: { teloBlockade: 'draw' } }).result).toEqual({ winner: 0, reason: 'blockade' });
    expect(new Game({ fen, options: { teloBlockade: 'win' } }).result).toEqual({ winner: 2, reason: 'blockade' });
    // The general blockade option does not affect telo.
    expect(new Game({ fen, options: { blockade: 'draw' } }).result).toEqual({ winner: 1, reason: 'blockade' });
  });
  it('reads settings saved with the older boolean blockade options', () => {
    expect(withDefaults({ blockadeLoses: false }).blockade).toBe('draw');
    expect(withDefaults({ teloBlockadeLoses: true }).teloBlockade).toBe('lose');
    expect(withDefaults({}).blockade).toBe('lose');
  });
  it('can start with the stones on the back rows (teloStart rows)', () => {
    const g = new Game({ variant: 'telo', options: { teloStart: 'rows' } });
    expect(toFen(g.position)).toBe('bbb/3/www w 0 1 -');
    expect(g.result).toBeNull();
    expect(g.legalMoves().length).toBe(5);
    expect(g.toRecord()).toContain('[Setup "rows"]');
    // Out and back: with the moved-stones rule (default) the row does not count yet.
    for (const t of ['a1-a2', 'c3-c2', 'a2-a1']) g.play(parseLegal(g.position, g.options, t)!);
    expect(g.result).toBeNull();
    // Without it, the untouched row is no line, but out and back makes one.
    const any = new Game({ variant: 'telo', options: { teloStart: 'rows', teloLineNeedsMoved: false } });
    expect(any.result).toBeNull();
    for (const t of ['a1-a2', 'c3-c2', 'a2-a1']) any.play(parseLegal(any.position, any.options, t)!);
    expect(any.result).toEqual({ winner: 1, reason: 'three-in-a-row' });
  });
  it('has its own repetition setting and a move limit', () => {
    const cycle = ['a1-a2', 'c3-c2', 'a2-a1', 'c2-c3'];
    const play = (options: Partial<ReturnType<typeof withDefaults>>) => {
      const g = new Game({ variant: 'telo', options: { teloStart: 'rows', ...options } });
      let ply = 0;
      while (!g.result && ply < 200) g.play(parseLegal(g.position, g.options, cycle[ply++ % 4])!);
      return [g.result?.reason, ply];
    };
    expect(play({})).toEqual(['repetition', 10]);
    expect(play({ repetitionDraw: 0 })).toEqual(['repetition', 10]);
    expect(play({ teloRepetitionDraw: 5 })).toEqual(['repetition', 18]);
    expect(play({ teloRepetitionDraw: 0, teloMoveLimit: 4 })).toEqual(['move-limit', 8]);
    expect(play({ teloRepetitionDraw: 0 })).toEqual(['move-limit', 60]);
  });
  it('can forbid the first stone on b2', () => {
    const g = new Game({ variant: 'telo', options: { teloNoCenterOpening: true } });
    expect(g.legalMoves().length).toBe(8);
    expect(parseLegal(g.position, g.options, '@b2')).toBeNull();
    g.play(parseLegal(g.position, g.options, '@a1')!);
    expect(parseLegal(g.position, g.options, '@b2')).not.toBeNull();
  });
  it('moves stones after all six are placed', () => {
    const g = new Game({ variant: 'telo' });
    for (const t of ['@a1', '@b1', '@c2', '@a2', '@b3', '@c1']) g.play(parseLegal(g.position, g.options, t)!);
    expect(g.legalMoves().every((m) => m.type === 'move')).toBe(true);
  });
  it('supports the 4-stone capture version', () => {
    const o = withDefaults({ teloVariant: 'capture' });
    expect(startFen('telo', o)).toBe(START_FEN.teloCapture);
    const pos = parseFen(START_FEN.teloCapture);
    expect(legalMoves(pos, o).every((m) => m.type === 'move' && m.steps[0].cap)).toBe(true);
  });
});

describe('vela', () => {
  it('default: the vela side may not capture while above the threshold; the attacker plays normally', () => {
    const g = new Game({ variant: 'tsivy', vela: 2 });
    g.play(parseLegal(g.position, g.options, 'f2-e3A')!);
    // Black (vela side, 20 stones > 7) only has non-capturing steps.
    const bm = g.legalMoves();
    expect(bm.length).toBeGreaterThan(0);
    expect(bm.every((m) => m.type === 'move' && m.steps.length === 1 && m.steps[0].cap === null)).toBe(true);
  });
  it('default: at the threshold the vela side captures again', () => {
    // Black (vela side) has exactly 7 stones, the tsivy threshold.
    const fen = 'BBBBBB3/9/9/1W1B5/W8 b 0 20 vB';
    const pos = parseFen(fen);
    expect(legalMoves(pos, opts).some((m) => m.type === 'move' && m.steps[0].cap)).toBe(true);
    const strict = withDefaults({ velaThresholdTsivy: 6 });
    expect(legalMoves(pos, strict).every((m) => m.type === 'move' && m.steps[0].cap === null)).toBe(true);
  });
  it('makes the vela side leave the attacker a capture', () => {
    const g = new Game({ variant: 'tsivy', vela: 2 });
    g.play(parseLegal(g.position, g.options, 'f2-e3A')!);
    for (const m of g.legalMoves()) {
      const after = applyMove(g.position, m, g.options).position;
      expect(legalMoves(after, g.options).some((x) => x.type === 'move' && x.steps[0].cap)).toBe(true);
    }
  });
  it('a vela side that cannot leave a capture loses, whatever the blockade rule', () => {
    const fen = '4BBBBB/5BBBB/9/9/W8 b 0 20 vB';
    for (const blockade of ['lose', 'draw', 'win'] as const) {
      expect(new Game({ fen, options: { blockade } }).result).toEqual({ winner: 1, reason: 'vela' });
    }
  });
  it('smith style: attacker takes one stone per move; vela side leaves a capture', () => {
    const g = new Game({ variant: 'tsivy', vela: 2, options: { velaStyle: 'smith', velaThresholdTsivy: 5 } });
    expect(g.legalMoves().every((m) => m.type === 'move' && m.steps.length === 1)).toBe(true);
    const pm = g.play(parseLegal(g.position, g.options, 'f2-e3A')!);
    expect(pm.captured.length).toBe(1);
    expect(g.legalMoves().every((m) => m.type === 'move' && m.steps[0].cap === null)).toBe(true);
  });
});

describe('perft (for cross-checking with the engine)', () => {
  it('counts start positions', () => {
    const counts = {
      tsivy: [1, 2, 3].map((d) => perft(parseFen(START_FEN.tsivy), opts, d)),
      dimy: [1, 2, 3].map((d) => perft(parseFen(START_FEN.dimy), opts, d)),
      telo: [1, 2, 3, 4].map((d) => perft(parseFen(START_FEN.telo), opts, d)),
    };
    console.log(JSON.stringify(counts));
    expect(counts.telo.slice(0, 3)).toEqual([9, 72, 504]);
  });
});
