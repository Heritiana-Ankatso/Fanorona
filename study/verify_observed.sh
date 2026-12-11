#!/bin/sh
# Tests of the findings that were tagged "Observed" in FINDINGS.md. Fixed seeds throughout.
# Usage: sh study/verify_observed.sh <work-dir> [stage...]     (from the repository root)
# Stages: openings exposure exposure-selfplay patterns   (default: all). Reports go to
# study/results/verify-*.txt; the raw games stay in <work-dir> (large, not committed).
# Needs the release engine build and python3 with numpy and pandas.
set -e
E=engine/target/release/fanorona-engine
W=${1:?work dir}; shift || true
STAGES=${*:-openings exposure exposure-selfplay patterns}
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
  $E study selfplay sivy 6000 2 30 1 20 $W/sivy-d2.tsv $W/sivy-d2.csv 20261213 2>/dev/null
  $E study selfplay dimy 40000 2 30 1 20 $W/dimy-d2.tsv $W/dimy-d2.csv 20261214 2>/dev/null
  python3 study/verify_exposure.py sivy $W/sivy-d2.csv $W/sivy-d4.csv > $R/verify-exposure-regression.txt
  python3 study/verify_exposure.py dimy $W/dimy-d2.csv >> $R/verify-exposure-regression.txt
fi
