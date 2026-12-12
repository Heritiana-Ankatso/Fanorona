#!/usr/bin/env python3
"""Exact check of the "single winning move" and "greedy capture" findings (dimy).

    python3 study/verify_exact.py tb-moves.tsv

Input: `fanorona-engine study tb-moves` or `solve-moves` (every legal move of balanced positions,
its exact win/draw/loss for the mover from the endgame tables, the number of replies and the
fewest stones a reply captures). Counts positions where exactly one move wins and how often that
move is a sacrifice (every reply captures more stones than the move did; so the mover is behind
in material before it wins). Also: how often the unique biggest capture is not a best move.
"""
import sys
from math import sqrt


def wilson(k, n):
    if n == 0:
        return (0, 0)
    p, z = k / n, 1.96
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


def fmt(k, n):
    lo, hi = wilson(k, n)
    return f"{k} of {n} ({100 * k / max(n, 1):.1f}%, 95% {100 * lo:.1f}-{100 * hi:.1f}%)"


seen = set()
unproven = 0
npos = 0
uniq = []
greedy = []
allwin = 0
for line in open(sys.argv[1]):
    f = line.rstrip("\n").split("\t")
    if f[0] in seen:
        continue
    seen.add(f[0])
    mv = []
    for x in f[1:]:
        path, cap, val, nrep, minrep = x.split(":")
        mv.append((path, int(cap), int(val), int(nrep), int(minrep)))
    if any(m[2] == 2 for m in mv):
        unproven += 1
        continue
    npos += 1
    best = max(m[2] for m in mv)
    wins = [m for m in mv if m[2] == 1]
    if len(wins) >= 1:
        allwin += 1
    if len(wins) == 1:
        uniq.append(wins[0])
    caps = [m for m in mv if m[1] > 0]
    if len(caps) >= 2:
        mx = max(m[1] for m in caps)
        top = [m for m in caps if m[1] == mx]
        if len(top) == 1:
            greedy.append(top[0][2] < best)

print(f"Distinct balanced positions (material within one stone) fully solved: {npos:,} ({unproven} more not proven within the node limit, left out)")
print(f"Positions where the side to move wins: {fmt(allwin, npos)}")
print(f"Positions where exactly one move wins: {fmt(len(uniq), npos)}")
sac = [m for m in uniq if m[4] >= 1 and m[4] > m[1]]
forced = [m for m in uniq if m[3] >= 1 and m[4] >= 1]
quiet = [m for m in uniq if m[1] == 0]
big = [m for m in uniq if m[1] >= 2]
print(f"  of those, the winning move is a sacrifice (every reply captures more than it did): {fmt(len(sac), len(uniq))}")
print(f"  of those, every reply is a capture (the opponent is forced to take): {fmt(len(forced), len(uniq))}")
print(f"  of those, the winning move is quiet (captures nothing): {fmt(len(quiet), len(uniq))}")
print(f"  of those, the winning move captures 2+ stones: {fmt(len(big), len(uniq))}")
print(f"Positions with a unique biggest capture (of 2+ capturing moves): {len(greedy):,}; "
      f"it is not a best move in {fmt(sum(greedy), len(greedy))}")
