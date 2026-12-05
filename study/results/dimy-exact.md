# Exact play in Fanoron-dimy: endgame tables, proof search, and what each reduction saves

Engine module `engine/src/egtb.rs` (shared by dimy and Sivy). Reproduce with
`fanorona-engine study tb-build | tb-solve | tb-verify | tb-check | tb-measure` (see `engine/README.md`).
Rules: engine defaults (blocked player loses, chains may stop early, no direction repeated).
Repetition counts as a draw. Measured on 4 cloud cores, 5 December 2026.

## Result

**Fanoron-dimy is a draw, and b2-c3A is White's only first move that does not lose.**
The other four first moves (c2-c3A, d2-c3A, b3-c3A, b3-c3W) are proven losses. The proof
takes about 1 second and 620,000 nodes with 7-stone tables, matching Schadd et al. (2008),
who found 5×5 a draw. Earlier, deep search had only shown three of the four losses.

## Endgame tables

Built backwards (retrograde analysis): positions where a capture is available are settled
at once from the smaller tables (every move there is a capture); the rest only have plain
moves, which stay in the same material, and are settled ply by ply through "un-moves".
Each position stores win/draw/loss and the distance to the end in plies.

| Tables up to | Positions | Build time | On disk |
| --- | --- | --- | --- |
| 6 stones | 13 million | 3 s | 12.5 MB (4.9 MB gzipped) |
| 7 stones | 67 million | 22 s | 72 MB |
| 9 stones | 1.6 billion | 12.7 min | 1.3 GB |

Longest win: 55 plies (dimy, 9 stones), 81 plies (Sivy, 6 stones), so the
50-moves-without-capture rule never cuts a table win short from a fresh count.
The 8 board symmetries would shrink dimy's tables 8-fold (4-fold on Sivy); they are
stored in full for simple, fast look-ups. Full figures: [tablebase-dimy-9.txt](tablebase-dimy-9.txt),
[tablebase-sivy-6.txt](tablebase-sivy-6.txt) (Sivy 2 v 2 = 57.0 / 35.2 / 7.7%, as Schadd et al.).

Checks: every table value follows from its children's values (unit test); the old
tablebase builder agrees on every 4-stone position; the proof search using only 4-stone
tables agrees with the 9-stone tables on 8,945 random positions of 5 to 9 stones (0 disagreements).

## The proof search

Instead of computing a score, it answers yes/no questions: "can the side to move win?"
and "can it avoid losing?". One move that answers yes is enough; the moment it is found,
the other moves are not looked at. A move "can't be good" exactly when it is proven to
lose (or, when a draw is already in hand, proven not to win), and the search stops
spending effort on it. The tables end every line that gets down to their size.

Reductions, all proven safe (they never change a result):

1. **Yes/no questions with cut-offs** (above): the core saving.
2. **Endgame tables** as leaves.
3. **Cache of proven results** (transpositions), kept between moves of a game.
4. **Symmetry**: the cache treats mirror images as the same position.
5. **Look-ahead in the cache** before searching (ETC): if any move leads to a position
   already proven lost for the opponent, stop at once.
6. **Merging moves** that lead to the same position (different capture paths).
7. **Repetition = draw**: a draw can be proven at all. A draw answer that leaned on a
   repetition is not cached, because it depends on the path.

Move ordering (captures and heuristic evaluation first) changes speed, never results.

### Table size against proof effort

372 positions with 10 to 22 stones, taken from depth-4 self-play games, each given at most
one million nodes:

| Tables up to | Proven | Median nodes | Total nodes |
| --- | --- | --- | --- |
| 4 stones | 208 (56%) | 547,000 | 199 M |
| 5 stones | 311 (84%) | 44,000 | 102 M |
| 6 stones | 364 (98%) | 3,400 | 32 M |
| 7 stones | 372 (100%) | 915 | 9.0 M |
| 8 stones | 372 (100%) | 202 | 2.5 M |
| 9 stones | 372 (100%) | 59 | 0.9 M |

Each extra stone in the tables cuts the work about 3- to 10-fold.

### Switching reductions off (6-stone tables, same 372 positions)

| Configuration | Proven | Total nodes |
| --- | --- | --- |
| everything on | 364 | 32.0 M |
| no symmetry | 364 | 34.1 M (+6%) |
| no cache look-ahead (ETC) | 364 | 34.4 M (+7%) |
| no merging of equal moves | 364 | 32.0 M (0%) |
| no move ordering | 351 | 39.9 M |
| no cache at all | 312 | 77.3 M |
| none of the above | 312 | 105 M |

The yes/no structure, the tables and the cache do almost all the work; symmetry and ETC
add a few percent each; equal-move merging is rare in dimy.

For comparison, a plain full-width search with 7-stone tables (no cache, no repetition
handling) looked at 11.4 million positions at depth 12 from the start and had still proven
only three of the five first moves, and neither the draw nor the b3-c3A loss.

## In the engine and the app

- Levels 7–10 in dimy: the engine first proves what it can (half the move time), plays the
  quickest proven win, never plays a move proven to lose, and lets the normal search choose
  among the rest. All levels from 7 up probe the tables inside the normal search, on Sivy too.
- `exact [movetime MS]` lists every legal move as win / draw / loss / unknown.
- Natively the engine builds 6-stone dimy tables (4-stone Sivy) on first use, or loads any
  size from `TablebasePath`. The web/Android app downloads the 6-stone dimy tables
  (4.9 MB, built by CI). With them the WebAssembly engine, playing a whole game against
  itself at level 10, proved the value of the position at all but 3 of its 28 moves within
  its time (0–5 s per move) and drew by repetition. Where it can't finish a proof in time,
  it still never plays a move it has proven to lose. With 7-stone tables (18 MB) it proves
  the start position in about 2 s.

## Sivy

The same code builds Sivy tables (6 stones in 4 minutes) and runs the proof search on Sivy.
On 575 Sivy positions with 10 to 12 stones from depth-4 games, 6-stone tables and at most
300,000 nodes each, it proved only 16 (5 wins, 2 draws, 9 losses). The 9×5 board needs bigger
tables (Schadd et al. used 7 stones plus a much longer search) before exact play is practical;
for now the Sivy tables make the normal search exact in endings of up to 4 stones (6 with
`TablebasePath`).
