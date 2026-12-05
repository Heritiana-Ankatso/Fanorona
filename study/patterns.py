#!/usr/bin/env python3
"""Patterns that win or lose many stones at once (Fanoron-dimy and Fanoron-tsivy).

Reads the output of `fanorona-engine study shots` (every legal move of sampled positions,
scored by the engine, with its best line) and counts, for balanced positions:
- moves that lose 3+ stones and why (stepping into a chain, open door, bait),
- single winning moves (3+ stones) and how many are a bait (sacrifice),
- how often the biggest capture loses 3+ stones.

Usage: python3 study/patterns.py shots-dimy.tsv shots-sivy.tsv
"""
import re

DIRS = [(1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,-1),(1,-1),(-1,1)]

class Board:
    def __init__(self, fen):
        parts = fen.split()
        rows = parts[0].split('/')
        self.h = len(rows)
        self.cells = {}
        for i, row in enumerate(rows):
            r = self.h - 1 - i
            f = 0
            for ch in row:
                if ch.isdigit():
                    f += int(ch)
                else:
                    self.cells[(f, r)] = ch.upper()
                    f += 1
            self.w = f
        self.stm = 'W' if parts[1] == 'w' else 'B'

    def copy(self):
        b = Board.__new__(Board)
        b.h, b.w, b.stm, b.cells = self.h, self.w, self.stm, dict(self.cells)
        return b

    def on(self, p):
        return 0 <= p[0] < self.w and 0 <= p[1] < self.h

    @staticmethod
    def name(p):
        return 'abcdefghi'[p[0]] + str(p[1] + 1)

    @staticmethod
    def pt(s):
        return ('abcdefghi'.index(s[0]), int(s[1:]) - 1)

    def strong(self, p):
        return (p[0] + p[1]) % 2 == 0

    def edge(self, p):
        return p[0] in (0, self.w - 1) or p[1] in (0, self.h - 1)

    def count(self, c):
        return sum(1 for v in self.cells.values() if v == c)

    def fen(self):
        rows = []
        for r in range(self.h - 1, -1, -1):
            s, e = '', 0
            for f in range(self.w):
                v = self.cells.get((f, r))
                if v:
                    if e: s += str(e); e = 0
                    s += v
                else:
                    e += 1
            if e: s += str(e)
            rows.append(s)
        return '/'.join(rows) + (' w' if self.stm == 'W' else ' b')

def parse_move(s):
    """'b3-b2W-a2A:3' -> (points, kinds, ncaptured)"""
    cap = None
    if ':' in s:
        s, c = s.split(':'); cap = int(c)
    toks = s.split('-')
    pts = [Board.pt(re.sub('[AW]$', '', t)) for t in toks]
    kinds = [t[-1] if t[-1] in 'AW' else '' for t in toks[1:]]
    return pts, kinds, cap

def play(board, mv):
    """Apply a move; returns (new board, info dict)."""
    pts, kinds, _ = parse_move(mv)
    b = board.copy()
    me = b.stm; op = 'B' if me == 'W' else 'W'
    captured = []
    for i in range(1, len(pts)):
        a, c = pts[i-1], pts[i]
        d = (c[0]-a[0], c[1]-a[1])
        del b.cells[a]; b.cells[c] = me
        if kinds[i-1] == 'A':
            q = (c[0]+d[0], c[1]+d[1])
            while b.on(q) and b.cells.get(q) == op:
                captured.append(q); del b.cells[q]; q = (q[0]+d[0], q[1]+d[1])
        elif kinds[i-1] == 'W':
            q = (a[0]-d[0], a[1]-d[1])
            while b.on(q) and b.cells.get(q) == op:
                captured.append(q); del b.cells[q]; q = (q[0]-d[0], q[1]-d[1])
    b.stm = op
    return b, {'from': pts[0], 'to': pts[-1], 'path': pts, 'captured': captured,
               'steps': len(pts)-1, 'kinds': kinds}

# ---------------------------------------------------------------------------------------------
# Pattern statistics from `fanorona-engine study shots` output.

import collections, sys

CAP = 2000


def ncap(mv):
    return parse_move(mv)[2] or 0


def load(path):
    """One record per distinct position: every legal move with its score and best line."""
    seen = set()
    for line in open(path):
        f = line.rstrip('\n').split('\t')
        if len(f) < 5 or f[2] in seen:
            continue
        seen.add(f[2])
        moves = []
        for fld in f[4:]:
            t = fld.split()
            moves.append({'mv': t[0], 'c': ncap(t[0]), 's': max(-CAP, min(CAP, int(t[1]))), 'pv': t[2:]})
        yield {'fen': f[2], 'moves': moves}


def line_kind(mv, pv):
    """How a line wins material for the side playing mv (pv: the replies that follow)."""
    c = [ncap(mv)] + [ncap(m) for m in pv[:4]] + [0] * 5
    if c[1] >= 1 and c[2] >= c[1] + 2:
        return 'bait'  # the opponent must capture, then we take more
    if c[1] >= 1 and c[2] >= 1 and c[4] >= c[3] + 2:
        return 'bait-deep'
    if c[0] == 0 and c[1] == 0 and c[2] >= 2:
        return 'quiet-threat'
    if c[0] >= 3:
        return 'big-capture'
    return 'other'


def material(fen):
    b = Board(fen)
    me = b.stm
    return b.count(me), b.count('B' if me == 'W' else 'W')


def report(path, T=300):
    n = 0
    shots = collections.Counter()
    shot_lure = 0
    traps = collections.Counter()
    greedy_pos = greedy_bad = 0
    for p in load(path):
        mv = p['moves']
        best = mv[0]
        us, them = material(p['fen'])
        if abs(us - them) > 1 or us + them < 6:
            continue  # balanced positions only
        n += 1
        if best['s'] >= T and best['s'] - mv[1]['s'] >= 250 and mv[1]['s'] < 150:
            k = line_kind(best['mv'], best['pv'])
            shots[k] += 1
            if k == 'bait':
                b1, _ = play(Board(p['fen']), best['mv'])
                b2, i1 = play(b1, best['pv'][0])
                _, i2 = play(b2, best['pv'][1])
                shot_lure += i1['to'] in i2['captured']
        if not -120 <= best['s'] <= 200:
            continue
        caps = [m for m in mv if m['c'] > 0]
        if len(caps) >= 2:
            mx = max(m['c'] for m in caps)
            g = [m for m in caps if m['c'] == mx]
            if len(g) == 1:
                greedy_pos += 1
                greedy_bad += g[0]['s'] <= best['s'] - T
        for m in mv[1:]:
            if m['s'] > best['s'] - T or m['s'] > -200 or not m['pv']:
                continue
            traps['all'] += 1
            k = line_kind(m['pv'][0], m['pv'][1:])
            if k in ('bait', 'bait-deep'):
                traps['bait'] += 1
                continue
            b1, i0 = play(Board(p['fen']), m['mv'])
            _, i1 = play(b1, m['pv'][0])
            if len(i1['captured']) >= 3:
                if i0['to'] in i1['captured']:
                    traps['step-in'] += 1
                elif set(i0['path'][:-1]) & set(i1['path'][1:]):
                    traps['door'] += 1
                else:
                    traps['other-capture'] += 1
            else:
                traps['deeper'] += 1
            if set(i0['path'][:-1]) & set(i1['path'][1:]):
                traps['through-vacated'] += 1
    out = [f'{path}', f'Balanced positions (material within one stone): {n}', '']
    ns = sum(shots.values())
    out.append(f'Positions with a single move that wins 3+ stones: {ns}')
    for k, c in shots.most_common():
        out.append(f'  {k:16s} {c:7d} {100 * c / max(ns, 1):5.1f}%')
    out.append(f'  bait shots where the capturing stone is taken back: {shot_lure}')
    out.append('')
    t = traps['all']
    out.append(f'Moves that lose 3+ stones compared with the best move: {t}')
    for k in ('step-in', 'door', 'other-capture', 'bait', 'deeper', 'through-vacated'):
        out.append(f'  {k:16s} {traps[k]:7d} {100 * traps[k] / max(t, 1):5.1f}%')
    out.append('')
    out.append(f'Positions where one capture is biggest: {greedy_pos}; it loses 3+ stones in {greedy_bad} '
               f'({100 * greedy_bad / max(greedy_pos, 1):.1f}%)')
    return '\n'.join(out) + '\n'


if __name__ == '__main__':
    for path in sys.argv[1:]:
        print(report(path))
