#!/usr/bin/env python3
"""Analyse self-play games written by `fanorona-engine study selfplay`.

    python3 study/analyse.py <variant> <tag> <games.tsv.gz> <samples.csv.gz> > report.md

Prints a Markdown report: results, first moves, material and tempo, which position
features predict the result (a linear model of the game score), a point-value table,
capture habits. Needs numpy and pandas.
"""
import gzip
import sys
from collections import Counter, defaultdict

import numpy as np
import pandas as pd

VARIANT, TAG, GAMES, SAMPLES = sys.argv[1:5]
W, H = {"tsivy": (9, 5), "dimy": (5, 5)}[VARIANT]
N = W * H
FILES = "abcdefghi"[:W]


def pct(x):
    return f"{100 * x:.1f}%"


def score_of(result):
    return {"1-0": 1.0, "0-1": 0.0, "1/2-1/2": 0.5}[result]


# ---------------------------------------------------------------- games
results = Counter()
reasons = Counter()
lengths = []
first = defaultdict(lambda: [0, 0, 0])  # white wins, draws, black wins
second = defaultdict(lambda: [0, 0, 0])
with gzip.open(GAMES, "rt") as f:
    for line in f:
        parts = line.rstrip("\n").split("\t")
        if len(parts) < 5:
            continue
        _, res, why, plies, moves = parts
        moves = moves.split()
        results[res] += 1
        reasons[f"{res} {why}"] += 1
        lengths.append(int(plies))
        k = {"1-0": 0, "1/2-1/2": 1, "0-1": 2}[res]
        if moves:
            first[moves[0]][k] += 1
        if len(moves) > 1:
            second[(moves[0], moves[1])][k] += 1

n = sum(results.values())
out = []
p = out.append
p(f"## {VARIANT}: {TAG}\n")
p(f"{n:,} games. White wins {pct(results['1-0'] / n)}, draws {pct(results['1/2-1/2'] / n)}, "
  f"Black wins {pct(results['0-1'] / n)}. Average length {np.mean(lengths):.1f} plies "
  f"(median {np.median(lengths):.0f}).\n")
p("| How games ended | Share |\n| --- | --- |")
for r, c in reasons.most_common(8):
    p(f"| {r} | {pct(c / n)} |")
p("")

p("### First moves (the first move of each game is chosen at random)\n")
p("| First move | Games | White wins | Draws | Black wins | White score |\n| --- | --- | --- | --- | --- | --- |")
for m, (w, d, b) in sorted(first.items(), key=lambda kv: -(kv[1][0] + kv[1][1] / 2) / sum(kv[1])):
    t = w + d + b
    p(f"| {m} | {t:,} | {pct(w / t)} | {pct(d / t)} | {pct(b / t)} | {(w + d / 2) / t:.3f} |")
p("")
if VARIANT == "tsivy" or n >= 100000:
    p("Most played replies (top 10 by games), score for White:\n")
    p("| Line | Games | White score |\n| --- | --- | --- |")
    for (a, b), (w, d, l) in sorted(second.items(), key=lambda kv: -sum(kv[1]))[:10]:
        t = w + d + l
        p(f"| {a} {b} | {t:,} | {(w + d / 2) / t:.3f} |")
    p("")

# ---------------------------------------------------------------- samples
s = pd.read_csv(SAMPLES)
s["us"] = s["us"].apply(lambda x: int(str(x), 16))
s["them"] = s["them"].apply(lambda x: int(str(x), 16))
s["score"] = (s["result"] + 1) / 2
s["diff"] = s["n_us"] - s["n_them"]
s["total"] = s["n_us"] + s["n_them"]
p(f"### Positions\n\n{len(s):,} sampled positions (the side to move's view).\n")

# Material and phase
phases = ([("opening (31-44 stones)", 31, 44), ("middlegame (13-30)", 13, 30), ("endgame (12 or fewer)", 1, 12)]
          if VARIANT == "tsivy" else
          [("opening (17-24 stones)", 17, 24), ("middlegame (9-16)", 9, 16), ("endgame (8 or fewer)", 1, 8)])
p("Average final score of the side to move by material difference (stones ahead) and phase:\n")
diffs = list(range(-4, 5))
p("| Phase | " + " | ".join(f"{d:+d}" for d in diffs) + " |")
p("| --- |" + " --- |" * len(diffs))
for name, lo, hi in phases:
    ph = s[(s.total >= lo) & (s.total <= hi)]
    cells = []
    for d in diffs:
        x = ph[ph["diff"] == d]
        cells.append(f"{x.score.mean():.2f}" if len(x) >= 200 else "")
    p(f"| {name} | " + " | ".join(cells) + " |")
p("")
p("Material is counted before the side to move plays, so in the opening and middlegame, where a capture is "
  "almost always available, the side to move is effectively ahead by its pending capture.\n")

# Features: linear model of the score
us_bits = ((s["us"].values[:, None] >> np.arange(N)[None, :]) & 1).astype(np.float32)
them_bits = ((s["them"].values[:, None] >> np.arange(N)[None, :]) & 1).astype(np.float32)
# Orient the board from the side to move: Black's view is rotated 180 degrees.
black = s["stm"].values == 1
us_bits[black] = us_bits[black][:, ::-1]
them_bits[black] = them_bits[black][:, ::-1]
strong = np.array([((i % W) + (i // W)) % 2 == 0 for i in range(N)])
s["strong_diff"] = us_bits[:, strong].sum(1) - them_bits[:, strong].sum(1)
s["mob_diff"] = s["legal_us"] - s["legal_them"]
s["cap_diff"] = s["maxcap_us"] - s["maxcap_them"]
s["exposed_diff"] = s["exposed_us"] - s["exposed_them"]
edge = np.array([(i % W) in (0, W - 1) or (i // W) in (0, H - 1) for i in range(N)])
s["edge_diff"] = us_bits[:, edge].sum(1) - them_bits[:, edge].sum(1)

feats = ["diff", "strong_diff", "edge_diff", "mob_diff", "maxcap_us", "maxcap_them", "exposed_us", "exposed_them"]
labels = {
    "diff": "material (stones ahead)",
    "strong_diff": "stones on strong points (ours minus theirs)",
    "edge_diff": "stones on the edge (ours minus theirs)",
    "mob_diff": "legal moves (ours minus theirs if it were their turn)",
    "maxcap_us": "largest capture available to us now",
    "maxcap_them": "largest capture they would have",
    "exposed_us": "our stones they could capture",
    "exposed_them": "their stones we can capture",
}
p("### What predicts the result\n")
for name, lo, hi in phases[:2] + phases[2:]:
    ph = s[(s.total >= lo) & (s.total <= hi)]
    if len(ph) < 2000:
        continue
    X = ph[feats].values.astype(np.float64)
    X = np.hstack([X, np.ones((len(X), 1))])
    beta, *_ = np.linalg.lstsq(X, ph.score.values, rcond=None)
    sd = ph[feats].std().values
    p(f"**{name}**, {len(ph):,} positions. Linear model of the final score (0 = loss, 1 = win); "
      "effect = change in expected score per unit, and per standard deviation:\n")
    p("| Feature | Per unit | Per s.d. |\n| --- | --- | --- |")
    for f_, b, d in sorted(zip(feats, beta[:-1], sd), key=lambda t: -abs(t[1] * t[2])):
        p(f"| {labels[f_]} | {b:+.3f} | {b * d:+.3f} |")
    p("")

# Point values: score ~ material + per-point occupancy (ours minus theirs), middlegame
for name, lo, hi in phases:
    ph_idx = ((s.total >= lo) & (s.total <= hi)).values
    if ph_idx.sum() < 5000:
        continue
    occ = us_bits[ph_idx] - them_bits[ph_idx]
    X = np.hstack([occ, np.ones((occ.shape[0], 1))])
    beta, *_ = np.linalg.lstsq(X, s.score.values[ph_idx], rcond=None)
    pv = beta[:N]
    pv = pv - pv.mean()
    # Symmetrise left-right (the board is symmetric; the start position nearly so).
    grid = pv.reshape(H, W)
    grid = (grid + grid[:, ::-1]) / 2
    p(f"**Point values, {name}**: change in expected score (x1000) for having one of our stones on the point "
      "rather than an average point, own side at the bottom, mirror-averaged:\n")
    p("| | " + " | ".join(FILES) + " |")
    p("| --- |" + " --- |" * W)
    for r in range(H - 1, -1, -1):
        p(f"| {r + 1} | " + " | ".join(f"{1000 * grid[r, f]:+.0f}" for f in range(W)) + " |")
    p("")

# Capture habits
caps = s[s.mv_kind == 1]
if len(caps):
    greedy = (caps.mv_cap == caps.maxcap_us).mean()
    p("### Capture habits\n")
    p(f"In {len(caps):,} sampled capturing moves, the engine chose the largest available capture "
      f"{pct(greedy)} of the time. Chains: {pct((caps.mv_steps > 1).mean())} of captures took more than one step "
      f"(average {caps.mv_steps.mean():.2f} steps). Approach steps were {pct(caps.mv_approach.sum() / caps.mv_steps.sum())} "
      "of capturing steps, withdrawal the rest.\n")
    nongreedy = caps[caps.mv_cap < caps.maxcap_us]
    if len(nongreedy) > 100:
        p(f"When it did not take the largest capture, it gave up {(nongreedy.maxcap_us - nongreedy.mv_cap).mean():.1f} "
          "stones on average against the largest option.\n")

print("\n".join(out))
