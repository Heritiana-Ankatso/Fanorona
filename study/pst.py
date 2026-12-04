#!/usr/bin/env python3
"""Fit point values (a piece-square table) from self-play samples.

    python3 study/pst.py <variant> <max-stones> <scale> <samples.csv.gz> [more.csv.gz ...]

Fits: final score ~ material difference + sum over points of (our stone - their stone),
on positions with at most <max-stones> stones, board seen from the side to move
(Black's view rotated). Point values are converted to hundredths of a stone by dividing
by the material coefficient, mirror-averaged, multiplied by <scale>, and printed as the
`pst=` setting of `fanorona-engine study evalmatch` (and as a grid on stderr).
"""
import sys

import numpy as np
import pandas as pd

variant, max_stones, scale = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
W, H = {"tsivy": (9, 5), "dimy": (5, 5)}[variant]
N = W * H
frames = [pd.read_csv(f, usecols=["stm", "n_us", "n_them", "us", "them", "result"]) for f in sys.argv[4:]]
s = pd.concat(frames)
s = s[(s.n_us + s.n_them) <= max_stones]
us = np.array([int(str(x), 16) for x in s.us], dtype=np.uint64)
them = np.array([int(str(x), 16) for x in s.them], dtype=np.uint64)
sh = np.arange(N, dtype=np.uint64)
ub = ((us[:, None] >> sh[None, :]) & np.uint64(1)).astype(np.float32)
tb = ((them[:, None] >> sh[None, :]) & np.uint64(1)).astype(np.float32)
black = s.stm.values == 1
ub[black] = ub[black][:, ::-1]
tb[black] = tb[black][:, ::-1]
occ = ub - tb
mat = (s.n_us - s.n_them).values[:, None].astype(np.float32)
X = np.hstack([mat, occ, np.ones((len(s), 1), np.float32)])
y = ((s.result.values + 1) / 2).astype(np.float32)
beta, *_ = np.linalg.lstsq(X, y, rcond=None)
pv = beta[1:N + 1]
pv = pv - pv.mean()
grid = pv.reshape(H, W)
grid = (grid + grid[:, ::-1]) / 2
cp = np.round(scale * 100 * grid / beta[0]).astype(int)
print(f"{len(s):,} positions, material coefficient {beta[0]:.3f}", file=sys.stderr)
for r in range(H - 1, -1, -1):
    print(f"{r + 1} " + " ".join(f"{v:+4d}" for v in cp[r]), file=sys.stderr)
print("pst=" + ":".join(str(v) for v in cp.reshape(-1)))
