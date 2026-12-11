#!/usr/bin/env python3
"""Sivy first-move ranking from fresh self-play games, with confidence intervals.

    python3 study/verify_openings.py games-depth4.tsv [games-depth6.tsv ...]

Games file columns: id, result, ending, plies, moves. For each of the five first moves,
White's score (win 1, draw 0.5) with a 95% Wilson interval on win rate, the rank order, and
how often each pairwise order of Schadd et al.'s published results holds (bootstrap over games).
"""
import sys
from collections import defaultdict
import numpy as np

MOVES = ["d3-e3A", "f2-e3A", "d2-e3A", "d3-e3W", "e2-e3A"]
OLD = {"d3-e3A": 0.814, "f2-e3A": 0.659, "d2-e3A": 0.497, "d3-e3W": 0.340, "e2-e3A": 0.271}  # results/selfplay-sivy-d4.md


for path in sys.argv[1:]:
    sc = defaultdict(list)
    for line in open(path):
        f = line.rstrip("\n").split("\t")
        if len(f) < 5:
            continue
        m = f[4].split()[0]
        sc[m].append({"1-0": 1.0, "1/2-1/2": 0.5, "0-1": 0.0}[f[1]])
    n = sum(len(v) for v in sc.values())
    print(f"## {path.split('/')[-1]}: {n:,} games\n")
    print("| First move | Games | White score | 95% interval | Draws | Earlier run (18,721 games, depth 4) |\n| --- | --- | --- | --- | --- | --- |")
    rng = np.random.default_rng(5)
    arr = {m: np.array(sc[m]) for m in MOVES if sc[m]}
    for m in sorted(arr, key=lambda k: -arr[k].mean()):
        a = arr[m]
        b = np.array([rng.choice(a, len(a)).mean() for _ in range(2000)])
        lo, hi = np.percentile(b, [2.5, 97.5])
        print(f"| {m} | {len(a):,} | {a.mean():.3f} | {lo:.3f} to {hi:.3f} | {(a == 0.5).mean():.0%} | {OLD[m]:.3f} |")
    print()
    # Probability that each pair keeps the order d3-e3A > f2-e3A > d2-e3A > d3-e3W > e2-e3A
    boot = {m: np.array([rng.choice(a, len(a)).mean() for _ in range(4000)]) for m, a in arr.items()}
    print("Bootstrap probability that the order of the earlier run holds for each neighbouring pair:\n")
    for x, y in zip(MOVES, MOVES[1:]):
        if x in boot and y in boot:
            print(f"- {x} above {y}: {(boot[x] > boot[y]).mean():.1%}")
    ok = np.all([boot[x] > boot[y] for x, y in zip(MOVES, MOVES[1:]) if x in boot and y in boot], axis=0)
    print(f"- the full order d3-e3A > f2-e3A > d2-e3A > d3-e3W > e2-e3A: {ok.mean():.1%}")
    top2 = np.minimum(boot["d3-e3A"], boot["f2-e3A"]) > np.maximum.reduce([boot[m] for m in MOVES[2:]])
    print(f"- both published draws (d3-e3A, f2-e3A) score above all three other moves: {top2.mean():.1%}")
    print(f"- e2-e3A is the lowest of the five: {(boot['e2-e3A'] < np.minimum.reduce([boot[m] for m in MOVES[:4]])).mean():.1%}\n")
