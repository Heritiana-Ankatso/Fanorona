#!/bin/sh
# Tests of the findings that were tagged "Observed" in FINDINGS.md. Fixed seeds throughout.
# Usage: sh study/verify_observed.sh <work-dir> [stage...]     (from the repository root)
# Stages: openings openings-extra exposure exposure-shallow exposure-selfplay exact patterns   (default: all). Reports go to
# study/results/verify-*.txt; the raw games stay in <work-dir> (large, not committed).
# Needs the release engine build and python3 with numpy and pandas.
set -e
E=engine/target/release/fanorona-engine
W=${1:?work dir}; shift || true
STAGES=${*:-openings openings-extra exposure exposure-shallow exposure-selfplay exact patterns}
R=study/results
mkdir -p "$W"
has() { for s in $STAGES; do [ "$s" = "$1" ] && return 0; done; return 1; }

if has openings; then
  # Fresh Sivy games, seed 20261211, one random first move then engine play with 30 cp noise.
  $E study selfplay sivy 6000 4 30 1 20 $W/sivy-d4.tsv $W/sivy-d4.csv 20261211 2>/dev/null
  $E study selfplay sivy 500 6 30 1 0 $W/sivy-d6.tsv $W/sivy-d6.csv 20261212 2>/dev/null
  python3 study/verify_openings.py $W/sivy-d4.tsv $W/sivy-d6.tsv > $R/verify-openings.txt
fi

if has exposure; then
  # Engine matches: exposure penalty against the default engine (which already has edge=-10).
  # Paired openings (4 random plies, both colours). Seeds differ from the earlier runs (11, 13).
  {
    for w in 10 20 40; do
      echo "sivy d4 exposure=$w vs default, 800 pairs, seed 201: $($E study evalmatch sivy 4 800 4 exposure=$w default 201)"
    done
    for w in 15 40; do
      echo "dimy d4 exposure=$w vs default, 600 pairs, seed 202: $($E study evalmatch dimy 4 600 4 exposure=$w default 202)"
    done
  } > $R/verify-exposure-matches.txt
fi

if has exposure-selfplay; then
  # The correlational claim again on fresh games (new seeds), same analysis as the old reports.
  # 15% of positions sampled, so that each phase has thousands of positions.
  $E study selfplay sivy 6000 2 30 1 150 $W/sivy-d2.tsv $W/sivy-d2.csv 20261213 2>/dev/null
  $E study selfplay sivy 2500 4 30 1 150 $W/sivy-d4b.tsv $W/sivy-d4b.csv 20261218 2>/dev/null
  $E study selfplay dimy 20000 2 30 1 150 $W/dimy-d2s.tsv $W/dimy-d2s.csv 20261214 2>/dev/null
  { python3 study/verify_exposure.py sivy $W/sivy-d2.csv $W/sivy-d4b.csv
    python3 study/verify_exposure.py dimy $W/dimy-d2s.csv; } > $R/verify-exposure-regression.txt
fi

if has openings-extra; then
  # Depth 5 and a second batch of depth 6, to see how the ranking moves with depth.
  $E study selfplay sivy 1500 5 30 1 0 $W/sivy-d5.tsv $W/sivy-d5.csv 20261215 2>/dev/null
  $E study selfplay sivy 1000 6 30 1 0 $W/sivy-d6b.tsv $W/sivy-d6b.csv 20261216 2>/dev/null
  cat $W/sivy-d6.tsv $W/sivy-d6b.tsv > $W/sivy-d6all.tsv
  python3 study/verify_openings.py $W/sivy-d5.tsv $W/sivy-d6all.tsv > $R/verify-openings-depth.txt
fi

if has exposure-shallow; then
  # Does the exposure penalty help when the search is too shallow to see captures itself?
  {
    for d in 1 2; do
      echo "sivy d$d exposure=20 vs default, 800 pairs, seed 203: $($E study evalmatch sivy $d 800 4 exposure=20 default 203)"
      echo "dimy d$d exposure=20 vs default, 800 pairs, seed 204: $($E study evalmatch dimy $d 800 4 exposure=20 default 204)"
    done
    echo "sivy d4 exposure=300 vs default, 200 pairs, seed 205 (control: a far too large weight must lose): $($E study evalmatch sivy 4 200 4 exposure=300 default 205)"
  } > $R/verify-exposure-shallow.txt
fi

if has exact; then
  # Exact values of every move of balanced dimy positions: 6-7 stones straight from the 7-stone
  # tables, 8-12 and 13-18 stones by the proof search on top of them (all from the fresh games).
  [ -d $W/tb7 ] || $E study tb-build dimy 7 $W/tb7 > $W/tb7.txt
  $E study tb-moves dimy $W/tb7 7 $W/dimy-d2.tsv 1 6 $W/tbm-6-7.tsv
  $E study solve-moves dimy $W/tb7 7 $W/dimy-d2.tsv 1 8 12 5000000 $W/tbm-8-12.tsv 2>/dev/null
  $E study solve-moves dimy $W/tb7 7 $W/dimy-d2.tsv 2 13 18 5000000 $W/tbm-13-18.tsv 2>/dev/null
  for r in 6-7 8-12 13-18; do
    echo "## dimy, $r stones"; echo
    python3 study/verify_exact.py $W/tbm-$r.tsv; echo
  done > $R/verify-exact.txt
fi

if has patterns; then
  # Fresh games, then every legal move of every 10th position scored by the engine (the same
  # depths as the original table: 10 on dimy, 6 on Sivy), classified by study/patterns.py.
  $E study selfplay dimy 6000 4 30 1 0 $W/dimy-d4f.tsv $W/dimy-d4f.csv 20261217 2>/dev/null
  $E study shots dimy $W/dimy-d4f.tsv 10 6000 10 $W/shots-dimy.tsv 2>/dev/null
  head -3000 $W/sivy-d4.tsv > $W/sivy-d4-3000.tsv
  $E study shots sivy $W/sivy-d4-3000.tsv 6 3000 10 $W/shots-sivy.tsv 2>/dev/null
  python3 study/patterns.py $W/shots-dimy.tsv $W/shots-sivy.tsv > $R/verify-patterns.txt
fi
