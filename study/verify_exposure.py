#!/usr/bin/env python3
"""Fresh-data check of "exposure is the strongest predictor after material".

    python3 study/verify_exposure.py <sivy|dimy> samples.csv [samples2.csv ...]

For each samples file (written by `study selfplay`) and phase, fits the same linear model as
analyse.py (score ~ material, exposure, largest captures, legal moves), with 200 bootstrap
resamples of whole games for the spread of each effect (per standard deviation), then ranks
the features. Also: among positions with equal material, the mean score by exposure
difference. Needs numpy and pandas.
"""
import sys
import numpy as np
import pandas as pd

variant = sys.argv[1]
PH = {"sivy": [("opening 31-44", 31, 44), ("middlegame 13-30", 13, 30)],
      "dimy": [("opening 17-24", 17, 24), ("middlegame 9-16", 9, 16)]}[variant]
F = ["diff", "exposed_us", "exposed_them", "maxcap_us", "maxcap_them", "legal_diff"]
NAMES = {"diff": "material", "exposed_us": "our stones capturable", "exposed_them": "their stones capturable",
         "maxcap_us": "our largest capture", "maxcap_them": "their largest capture", "legal_diff": "legal moves diff"}


def fit(d):
    X = np.hstack([d[F].values.astype(float), np.ones((len(d), 1))])
    beta = np.linalg.lstsq(X, d.score.values, rcond=None)[0]
    return beta[:-1] * d[F].values.std(0)


for path in sys.argv[2:]:
    s = pd.read_csv(path)
    s["score"] = (s["result"] + 1) / 2
    s["diff"] = s.n_us - s.n_them
    s["total"] = s.n_us + s.n_them
    s["legal_diff"] = s.legal_us - s.legal_them
    s["xd"] = s.exposed_us - s.exposed_them
    print(f"## {variant}: {path.split('/')[-1]} ({len(s):,} sampled positions, {s.game.nunique():,} games)\n")
    for name, lo, hi in PH:
        d = s[(s.total >= lo) & (s.total <= hi)].reset_index(drop=True)
        if len(d) < 2000:
            continue
        eff = fit(d)
        games = d.game.unique()
        rng = np.random.default_rng(1)
        by = {g: x for g, x in d.groupby("game").indices.items()}
        boots, ranks = [], []
        for _ in range(200):
            pick = rng.choice(games, len(games))
            idx = np.concatenate([by[g] for g in pick])
            e = fit(d.iloc[idx])
            boots.append(e)
            order = np.argsort(-np.abs(e))
            ranks.append([int(np.where(order == i)[0][0]) + 1 for i in range(len(F))])
        boots, ranks = np.array(boots), np.array(ranks)
        print(f"**{name}**, {len(d):,} positions. Effect per standard deviation (95% interval from 200 game-level bootstraps), rank by size:\n")
        print("| Feature | Effect | 95% interval | Rank 1st/2nd/3rd+ of bootstraps |\n| --- | --- | --- | --- |")
        for i in np.argsort(-np.abs(eff)):
            lo_, hi_ = np.percentile(boots[:, i], [2.5, 97.5])
            r = ranks[:, i]
            print(f"| {NAMES[F[i]]} | {eff[i]:+.3f} | {lo_:+.3f} to {hi_:+.3f} | {(r==1).mean():.0%} / {(r==2).mean():.0%} / {(r>=3).mean():.0%} |")
        print()
        e = d[d["diff"] == 0]
        e = e[e.total.between(lo, hi)]
        print("Equal material only, mean score of the side to move by (their exposure minus ours):\n")
        print("| exposure ours - theirs | positions | mean score |\n| --- | --- | --- |")
        for k in sorted(e.xd.unique()):
            g = e[e.xd == k]
            if len(g) >= 200 and abs(k) <= 3:
                print(f"| {k:+d} | {len(g):,} | {g.score.mean():.3f} |")
        print()
