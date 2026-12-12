# Strategy study

Tools and results for studying Fanorona strategy empirically: many engine games,
endgame tablebases, and engine matches that test each candidate principle.
The findings are in [FINDINGS.md](FINDINGS.md).

## Contents

| Path | What it is |
| --- | --- |
| `FINDINGS.md` | Principles found so far, with the evidence for each |
| `analyse.py` | Turns a self-play run into a Markdown report (results, first moves, material, feature model, point values, capture habits) |
| `verify_observed.sh`, `verify_openings.py`, `verify_exposure.py`, `verify_exact.py` | Tests of the findings that were tagged *Observed* (new games, matches, exact table checks); reports in `results/verify-*.txt` |
| `pst.py` | Fits point values (a piece-square table) from self-play samples, for `evalmatch` |
| `telo/` | The complete Fanoron-telo database (`telo.txt`, every position with its exact result) and `explorer.html` to browse it |
| `results/` | Reports: self-play runs, tablebases, Fanoron-telo, evaluation matches, deep first-move searches |
| `games/` | The strongest games (depth 4), one per line: id, result, how it ended, plies, moves in point path. All games (2.4 million from the cloud runs, plus the laptop runs) are kept outside the repository (compressed with xz) and are planned for a GitHub release `selfplay-data`. |

## Reproducing

All tools are subcommands of the engine (`cd engine && cargo build --release`) and use every core.

```sh
E=engine/target/release/fanorona-engine

# Fanoron-telo: the complete position database and game counts
$E study telo-db /tmp/telo.tsv 3000000 11 > study/results/telo-database.txt
# Fanoron-telo: every winning pattern, and lookahead plus pattern knowledge
$E study telo-patterns > study/results/telo-patterns.txt
$E study telo-patterns rows > study/results/telo-patterns-rows.txt
$E study telo-horizon 3 rows exits   # 2-4 moves; laka | exits; rows = back-row start
# Fanoron-telo: every position, by phase
$E study telo > study/results/telo.txt

# Endgame tablebases (all positions up to N stones, side to move's view)
$E study tablebase dimy 7  > study/results/tablebase-dimy-7.txt   # about 2 minutes
$E study tablebase sivy 5 > study/results/tablebase-sivy-5.txt  # about 5 minutes

# Self-play: <variant> <games> <depth> <noise-cp> <random-plies> <sample-per-mille> <games> <samples> [seed]
$E study selfplay sivy 1000000 1 30 1 10 games.tsv samples.csv 12345
gzip games.tsv samples.csv
python3 study/analyse.py sivy "depth 1" games.tsv.gz samples.csv.gz > report.md

# Evaluation matches: <variant> <depth|Nms> <pairs> <random-plies> <evalA> <evalB> [seed]
$E study evalmatch sivy 4 200 4 edge=-10 default 11
$E study evalmatch sivy 4 200 4 "$(python3 study/pst.py sivy 30 0.5 samples.csv.gz)" default 11
```

The runs reported in `results/` used seed 12345 for self-play and seeds 11 and 13 for
matches, so they can be repeated exactly. Every game starts with one random first move;
evaluation matches start each pair of games from the same 4 random plies, once with each
side as White.

Evaluation settings (`evalA`, `evalB`): `default`, or comma-separated `strong=N` (bonus per
stone on a strong point, default 4), `edge=N` (per stone on the edge), `exposure=N`
(penalty per own stone the opponent could capture), `pst=v1:v2:...` (point values in
hundredths of a stone, a1 first, own side at the bottom).
