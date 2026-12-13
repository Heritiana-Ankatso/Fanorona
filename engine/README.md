# Fanorona engine

A Fanorona engine for all three games — **Fanoron-telo** (3×3), **Fanoron-dimy** (5×5)
and **Fanoron-tsivy** (9×5) — with strength levels 1–10 and a simple text protocol
(FEP) that apps can drive from the command line or through WebAssembly.

Rules follow the project's rules specification, with Heritiana's decisions of
4 December 2026 on the open points D1–D8. Every disputed rule is an option.

Written in Rust with no dependencies.

```sh
cargo test --release                 # all tests
cargo build --release                # target/release/fanorona-engine
./wasm/build.sh                      # wasm/fanorona_engine.wasm (needs the wasm32-unknown-unknown target)
node wasm/smoke-test.mjs             # checks the WASM build
```

## Using it

```
$ target/release/fanorona-engine
position startpos sivy moves f2 7A
go level 7
info depth 1 score cp 208 nodes 174 time 0 pv c3 9W7W
...
info depth 6 score cp -90 nodes 510231 time 358 pv d5 2A e1 7A8A b5 2A g3 1W ...
bestmove d5 2A
legal
legal 5
move c3 9W7W	path c3-d4W-c5W	captures 3
move c3 9W	path c3-d4W	captures 2
...
```

Other modes: `fanorona-engine solve telo` (exact solution of the 3×3 game) and
`fanorona-engine match <variant> <levelA> <levelB> <games> [movetime-ms]` (self-play).

### FEP protocol

One command per line, modelled on chess's UCI. Type `help` for the full list.

| Command | Reply |
|---|---|
| `fep` | `id …`, `option …` lines, then `fepok` |
| `isready` | `readyok` |
| `setoption name <N> value <V>` | nothing, or `error …` |
| `newgame [sivy\|dimy\|telo]` | nothing (clears the hash table) |
| `position startpos [variant] [moves …]` / `position fen <FEN> [moves …]` | nothing, or `error move N: …` |
| `play <move> …` | `played <move>` per move, then `status …` |
| `go [level L] [depth D] [movetime MS] [nodes N]` | `info …` lines, then `bestmove <move>` or `bestmove none` + `status …` |
| `legal` | `legal <n>`, then `move <stored>\tpath <point path>\tcaptures <k>` per move |
| `convert <move>` | both notations of a legal move |
| `status` | `status ongoing` / `status win <white\|black> <capture\|blockade\|line\|vela>` / `status draw <repetition\|no-capture-limit\|move-limit\|blockade>` |
| `fen`, `d` | current position |
| `perft <D>`, `divide <D>` | move-generator counts |

**Names.** The 9×5 game is Fanoron-tsivy; on its own its name is Sivy ("nine"), so
the protocol keyword is `sivy`. The older spellings `tsivy` and `velaThresholdTsivy` are
still accepted.

**Moves.** The engine writes stored direction notation (`f2 7A`, `b2 6A8A`, `e2 8`, `@b2`)
and reads either that or point path (`f2-e3A`, `b2-c2A-c3A`, `e2-e3`). A stored move
can contain a space, so readers pair tokens: a two-character point token (`f2`) is
always followed by its direction token (`7A`).

**Scores** are `cp <n>` (hundredths of a stone, from the side to move) or
`win <plies>` / `loss <plies>`.

**FEN** as in spec section 11 (in telo, a lowercase `w`/`b` is a stone that has not
moved since it was placed), flags `-`, `o` (opening single step), `vB`/`vW`
(vela game, naming the vela side), `c` (telo capture version), combinable (`ovB`).

### Options

| Option | Default | Rule |
|---|---|---|
| `Level` | 10 | strength, 1–10 |
| `Hash` | 16 | hash table MB |
| `Seed` | clock | random seed for levels 1–6 |
| `openingSingleStep` | false | D2: each player's first move stops after one capture step |
| `directionRule` | `no-repeat` | D1: `alternate` also forces approach/withdrawal to alternate |
| `compulsoryContinuation` | false | D3: chains may stop early (decided) |
| `blockade` | `lose` | D4, Sivy and dimy: a player with stones but no legal move `lose`s, `draw`s, or `win`s (the last mover loses). `blockadeLoses true/false` still works |
| `repetitionDraw` | 3 | D5: threefold repetition draws (0 = off) |
| `noCaptureLimit` | 100 | D5: plies without capture before a draw (0 = off; not in telo) |
| `teloVariant` | `row` | D8: three-in-a-row (decided) or `capture` |
| `velaThresholdSivy` | 7 | vela side may not capture while it has more stones than this |
| `velaThresholdDimy` | 5 | same for dimy |
| `velaStyle` | `no-capture` | Heritiana's vela rule; `smith` = Paul Smith's single-stone version |
| `velaMustLeaveCapture` | true | D7: while restricted, the vela side must leave the attacker a capture, or it loses |
| `teloLineNeedsMoved` | true | telo: three in a row wins only when all three stones have moved since placement |
| `teloBlockade` | `lose` | the same for telo. `teloBlockadeLoses true/false` still works |
| `teloRepetitionDraw` | 3 | telo: draw when a position occurs this many times (5 = fivefold, 0 = off); `repetitionDraw` covers the other games |
| `teloMoveLimit` | 30 | telo: draw once each player has made this many moves, placements included (0 = off); `status draw move-limit` |
| `teloStart` | `empty` | telo: `rows` starts with each side's stones on its own back row (`bbb/3/www w 0 1 -`), no placement; the untouched rows never count as a line |
| `teloNoCenterOpening` | false | telo: the first stone of the game may not go on b2 (makes telo a draw) |
| `edgePenalty` | 10 | evaluation: hundredths of a stone per own stone on the board's edge (0 = the v0.3 evaluation) |
| `ownBook` | true | levels 7–10 play White's first move from the opening book |

## In an app (WebAssembly)

```js
import { FanoronaEngine } from './fanorona-engine.js';
const engine = await FanoronaEngine.load(new URL('./fanorona_engine.wasm', import.meta.url));
const move = engine.chooseMove('BBBBB/BBBBB/BW1BW/WWWWW/WWWWW w 0 1 -', 5); // "b2 9A"
```

The module is about 235 KB, imports only `env.now_ms`, and exports `fep_alloc`,
`fep_command`, `fep_output_len`. A search blocks for up to the level's time budget,
so run it in a Web Worker. The same commands work as with the binary.

## Strength levels

| Level | Depth | Root noise (stones) | Time budget |
|---|---|---|---|
| 1 | 1 | ±3 | 0.2 s |
| 2 | 1 | ±1.5 | 0.2 s |
| 3 | 2 | ±0.9 | 0.3 s |
| 4 | 2 | ±0.45 | 0.3 s |
| 5 | 3 | ±0.25 | 0.5 s |
| 6 | 4 | ±0.1 | 0.5 s |
| 7 | 6 | 0 | 1 s |
| 8 | 8 | 0 | 1.5 s |
| 9 | 12 | 0 | 3 s |
| 10 | 64 | 0 | 5 s |

Low levels add random noise to each root move's score, so they make plausible
mistakes rather than random ones, but never miss a forced win. Self-play on Sivy
(12 games per pair, 0.2 s per move, colours alternating) shows each level beating the
one below: 1–2: 1–9 (2 draws), 2–3: 2–10, 3–4: 3–8 (1), 4–5: 0–11 (1), 5–6: 2–8 (2),
6–7: 1–9 (2); 7 against 10 (0.5 s per move): 0–4 with 2 draws.

The search is alpha-beta (PVS) with iterative deepening, aspiration windows, a
transposition table, killer and history move ordering, late-move reductions for
non-capturing moves, and up to 4 extra plies past the horizon while the side to move
must capture. Version 0.2 scored 56% against 0.1 (40 Sivy games, 0.15 s per move). Evaluation:
material, a small bonus for stones on strong points, a penalty of 0.1 stone per stone on
the board's edge, and in endgames a pull toward the enemy stones. The edge penalty comes
from the strategy study (`study/FINDINGS.md`: about +120 Elo on Sivy, +35 on dimy at
depth 4). At equal time (0.15 s per move, 80 games, random openings) version 0.4 scored
58% against 0.3 on Sivy (+34 −21 =25, about +55 Elo) and 51% on dimy (+30 −28 =22, even).

**Opening book** (levels 7–10, option `ownBook`): from the standard start position,
White plays d3-e3A or f2-e3A on Sivy (both drawn in Schadd et al.'s solution; the other
first moves give Black about two thirds of a stone) and b2-c3A on dimy (the other first
moves lose, three of them by force). Black and later moves are searched. About 1.5–2 million positions per second natively.

**Fanoron-telo** is solved outright: from level 6 up the engine plays from the
retrograde solution (computed in about 0.3 s natively on first use), so it never spoils a won
or drawn position. `cargo test --test telo` checks this over every reachable position.
Levels 1–5 still search with noise, so beginners can beat it.

## Exact play: endgame tables and proof search (dimy, Sivy)

`src/egtb.rs` builds endgame tables by retrograde analysis for Fanoron-dimy and
Fanoron-tsivy (win/draw/loss and distance in plies for every position up to N stones), and
runs a proof search on top of them that answers "can the side to move win?" and "can it
avoid losing?". With 7-stone tables it proves in about a second that **dimy is a draw and
b2-c3A is the only first move that does not lose**. Measurements: [../study/results/dimy-exact.md](../study/results/dimy-exact.md).

- **Levels 7–10** probe the tables inside the normal search (dimy and Sivy). In dimy they
  also run the proof search first (half the move time): they play the quickest proven win,
  never a move proven to lose, and let the normal search choose among the rest (`exactDimy`).
- **Tables**: built in memory on first use (`dimyTablebaseStones` 6, `sivyTablebaseStones` 4;
  5 and 3 in WebAssembly), or loaded from `TablebasePath` (a folder of `.tb` files or one
  bundle file). In WebAssembly, `engine.loadTables(bytes)` loads a bundle.
- **`exact [movetime MS]`** lists every legal move with `value win|draw|loss|unknown`, then
  `exact <value of the position>`. When the tables hold exact distances for the position (up to 6 stones of the
  7-stone app bundle) a `distance <plies>` line comes just before it.
- **`length [movetime MS]`** plies to the end of a won or lost position with best play (`length 21`, or
  `length unknown`): found by deepening over the winning moves only, the win/draw/loss tables and the proof
  cache pruning the rest, so it works above the tables' stone count. Run `exact` first.
- The tables model the default chain rules (`directionRule no-repeat`, chains may stop early)
  and any `blockade` rule; they are not used during the vela restriction or a single-step
  first move. Repetition counts as a draw; a table win is only trusted if it ends within the
  `noCaptureLimit`.
- A compact bundle (`dtm-<n>`, format `FTB2`) keeps distances up to n stones and stores the
  larger tables as win/draw/loss, two bits per position: the 7-stone dimy bundle is 11 MB
  gzipped instead of 30. The proof search uses those results as they are; inside such a
  table the engine converts a win by proving again until a capture reaches the tables with
  distances (80 of 80 random won 7-stone positions converted against perfect defence).

```sh
fanorona-engine study tb-build dimy 9 tables/          # 1.6 billion positions, 13 min on 4 cores
fanorona-engine study tb-bundle dimy tables/ 6 dimy-6.ftb   # one file for the app
fanorona-engine study tb-bundle dimy tables/ 7 dimy-7.ftb dtm-6   # compact: 7 stones as win/draw/loss
fanorona-engine study tb-solve dimy tables/ 7 10            # every first move, 10 s budget
fanorona-engine study tb-verify dimy tables/ 9 4 300        # proof search vs. bigger tables
fanorona-engine study tb-measure dimy tables/ 6 games.tsv:300 1000000 full no-sym no-tt
```

## Measuring changes

`tools/duel.py NEW OLD --games 60 --movetime 150 [--variant dimy]` plays two engine
binaries against each other over random openings, each played with both colours.
At 40–60 games the noise is about ±7%, so only keep changes that clear it.
Tried without measurable gain (v0.2): threat and liberty terms in the evaluation, and
wider or deeper capture extensions.

## Releases

Bump `version` in `engine/Cargo.toml` and merge to main: `.github/workflows/engine-release.yml`
sees a version with no release yet, tests and builds Linux, macOS and Windows binaries
plus the WASM build, and publishes them as release `engine-v<version>`.

## Results so far

* **Perft** (complete moves; each stopping point of a chain counts) matches the app's
  TypeScript rules core: Sivy 5, 39, 724, 18026; dimy 5, 21, 202, 3469;
  telo 9, 72, 504, 3024, 15120, 60480, 241920, 924480.
* **Fanoron-telo is a draw** under Heritiana's rule that a line wins only when all
  three of its stones have moved since they were placed (`teloLineNeedsMoved`, on by
  default). Every first placement draws. Without that rule (plain three men's morris
  with one-step moves) White wins by placing first on b2; forbidding that first
  placement (`teloNoCenterOpening`) also makes it a draw. Checked by the engine's
  solver and by an independent Python solver (149,150 reachable positions).
* The 4-stone capture version of telo is a White win in 11 plies, matching
  Schadd et al. 2008, which validates the move generator against a published result.

## Strategy study

`fanorona-engine study ...` runs the strategy study: self-play, endgame tablebases, the
Fanoron-telo solver and lookahead checks, and evaluation matches (`study evalmatch`, with
`--eval`-style parameters such as `edge=-10`). Findings, data and how to reproduce them are in
[../study/](../study/), starting with [FINDINGS.md](../study/FINDINGS.md). The main result for
the engine: penalising edge stones (`edge=-10`) gains about 110–130 Elo on Fanoron-tsivy and
35–45 Elo on Fanoron-dimy at depth 4.

## Design guesses to confirm

* **Vela threshold.** Phase 1 lasts while the vela side has *more* than 7 (Sivy) or
  5 (dimy) stones; at exactly 7 it may capture. During phase 1 the vela side may only
  make non-capturing moves even if a capture exists, and each must leave the attacker a
  capture (D7); a vela side with no such move loses. The attacker plays normal rules.
* **Blockade default** is "lose"; Heritiana wants all three outcomes available (lose, draw, or
  the last mover loses), so `blockade` and `teloBlockade` are options. Telo is a draw under all three.
  A vela side that has steps but cannot leave a capture loses whatever the blockade rule
  (`status win <attacker> vela`).
* **FEN flag `c`** for the telo capture version is the engine's own addition.
* **No-capture limit** counts plies (100 = 50 moves each). Telo placements reset it.
* **Repetition** compares stones and side to move. Inside the search any repeat
  counts as a draw (the usual engine shortcut).
* **Perft convention:** game-over positions are not expanded; repetition and the
  no-capture limit are ignored.

## Not done yet

* `stop` during a search (the native binary searches synchronously; use `movetime`).
* A deeper opening book, endgame tables, and exposure in the evaluation (worth testing at equal time).
* Android build: the same crate compiles for Android targets, or the app can use the WASM build.
