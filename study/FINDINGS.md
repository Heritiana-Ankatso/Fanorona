# Fanorona strategy: findings from simulation

First results of the strategy study, 4 December 2026. Each principle is tagged with how it
was established:

- **Proven**: exact, from a solved table (every position checked).
- **Tested**: an engine using the principle beat one without it in paired matches.
- **Observed**: a pattern in self-play statistics, not yet tested.

Observed findings were tested on 12 December 2026 (new games with new seeds, larger engine
matches, exact table checks; evidence in the last section, [verify-*.txt](results/)). They now
carry one of three marks: **Confirmed** (the test reproduced it), **Rejected** (the test
contradicted it, or it could not be reproduced), **Open** (the test could not decide).

The data: Fanoron-telo solved completely; endgame tablebases for every Fanoron-dimy position
with up to 7 stones (77 million positions) and every Fanoron-tsivy position with up to 5
stones (40 million); 2.4 million self-play games (1,000,000 each of dimy and Sivy at depth 1,
200,000 each at depth 2, 20,000 dimy and 258,721 Sivy at depth 4; the 240,000 Sivy depth-4 games
played on Heritiana's laptop are counted in the opening tables only, the games stay private); deep engine searches of
every first move; and paired engine matches. How to reproduce everything is in
[README.md](README.md). The raw reports are in [results/](results/).

The centre point b2 of the telo board, the e3 of Sivy and the c3 of dimy are called the
**Laka**. Rules are the engine defaults (rules spec with Heritiana's decisions), with the
Fanoron-telo line rule: a line wins only when all three of its stones have moved.

## Summary for players

1. **Fanoron-telo: look four moves ahead and never let your Laka stone be forced out, and you
   cannot lose.** Three moves plus the Laka rule is not quite enough. *Proven.*
2. **Keep stones off the edge.** It is the single most valuable positional idea found.
   An engine that penalises edge stones beats the standard engine by about 110–130 Elo on
   the 9×5 board and 35–45 Elo on 5×5. *Tested.*
3. **Strong points (with diagonals) are worth holding.** Removing the engine's small bonus
   for them costs 45–60 Elo. In calm endgames, the defender's stones on strong points are
   what saves draws. *Tested and proven.*
4. **Stones that can be captured next move are the clearest sign after material**: leave none
   of yours hanging, and count the opponent's.
   *Confirmed* as a predictor (3 of 3 new runs, 8 of 9 runs in all). As an engine rule it is
   *Tested*, and it helps only a shallow search on the 9×5 board (+22 to +32 Elo at depth 1–2);
   at depth 4 on 9×5 and at every depth on 5×5 it gains nothing (about 0 Elo).
5. **In small endings, one extra stone usually wins, and having the move is worth almost
   as much.** This contradicts the older rule of thumb that you need more than three extra
   stones. *Proven.*
6. **Openings matter a lot.** On 9×5, d3-e3A and f2-e3A, the two first moves proven to draw
   (Schadd et al.), are the two best in depth-4 self-play, and a deep search agrees. The
   ranking of the other three, and of all five at depth 5–6, does not hold: e2-e3A is not the
   worst, and at depth 6 d3-e3A falls to fourth. *Confirmed* for the top two at depth 4 and in
   deep search; *Rejected* as a general ranking from self-play.

## Fanoron-telo

The solved game, with the moved-stones rule, is a **draw**, and every first placement and every
reply to it is a draw too ([telo.txt](results/telo.txt)).

**A blocked player: loses, draws, or wins.** All three rules are kept as an option (Heritiana,
5 December 2026; engine and app option `teloBlockade` = lose, draw or win, default: lose; "win"
means the player who made the last move loses). The game is a draw under every one of them,
every first placement and reply stays a draw, and only 504 of the 146,486 reachable unfinished
positions change result from one rule to another
([telo-blockade-draws.txt](results/telo-blockade-draws.txt),
[telo-blockade-wins.txt](results/telo-blockade-wins.txt)). The lookahead results below hold
under all three: four moves plus the Laka rule never loses, three moves plus the Laka rule can.
*Proven.*

**How long can a won telo game take?** With best play, a player who is winning completes a
line within 11 plies (6 of their own moves) from any reachable position. This is the same
under every blockade rule and with either start ([telo.txt](results/telo.txt), "Longest
forced win"). The default move limit of 30 moves each (option `teloMoveLimit`) is therefore
generous: it never stops a game in which someone has a forced win and has the time to use it.
*Proven.*

**Stones starting on the back rows** (option `teloStart` = rows: White a1-b1-c1, Black a3-b3-c3,
no placement). With the moved-stones rule this is also a **draw**, under all three blockade rules
([telo-rows.txt](results/telo-rows.txt)); only 4 of its 16,082 reachable unfinished positions
depend on the blockade rule. It is a sharper game: of White's five first moves and Black's
replies, 6 of the 14 pairs already lose for Black (for example a1-a2 b3-b2, White wins in 7
plies); safe replies exist to every first move. Without the moved-stones rule, White wins at
once by stepping a corner stone out and back (a1-a2, any reply, a2-a1), which completes the
back row with a moved stone ([telo-rows-any-line.txt](results/telo-rows-any-line.txt)). *Proven.*

### The complete telo database

All 149,150 positions that can arise from the empty board are in [telo/telo.txt](telo/telo.txt),
each with its exact result and distance to the end. One line per position: nine characters
for the board (a1 b1 c1 a2 … c3; `W`/`B` a stone that has moved, `w`/`b` one not yet moved
since placement, `.` empty), the side to move (`w`/`b`), its result (`W`in, `D`raw, `L`oss)
and the number of plies to the end with best play. [telo/explorer.html](telo/explorer.html)
lets you play through it in a browser. Summary: [telo-database.txt](results/telo-database.txt).

- The longest forced win takes 11 plies (6 moves of the winner).
- With perfect play only 74,774 of the positions can occur, and they form cycles: a perfect
  game never ends by itself.
- **There is no finite list of every game.** Without the repetition rule there are infinitely
  many. With it, the number is finite but astronomical: 60,480 ways to place the stones (288
  of which leave White with no legal move), 57.5 million different games 11 plies long, and
  2.8 × 10^24 at 40 plies. Games in which no position ever repeats number very roughly
  10^80 to 10^110. The database of positions is the part that can be complete, and it is.

### How far ahead must a player look?

A player who looks N moves ahead (a move is one turn by each player, as in chess) and rejects
any move after which the opponent can force a line within that horizon. With the Laka rule
the player also rejects any move after which the opponent can force a position where all
its legal moves take its stone off the Laka. Checked exhaustively over every game the player
can reach against any opponent; loss rates are against a perfect opponent when the player
picks at random among the moves it accepts ([telo-lookahead.txt](results/telo-lookahead.txt)).

| Looks ahead | Can it lose? | Loses vs perfect play (White / Black) |
| --- | --- | --- |
| 2 moves | yes | 22.7% / 25.6% |
| 2 moves + Laka rule | yes | 7.2% / 11.6% |
| 3 moves | yes | 7.2% / 8.6% |
| 3 moves + Laka rule | yes | 2.3% / 2.3% |
| 4 moves | yes | 2.2% / 3.6% |
| **4 moves + Laka rule** | **never** | **0% / 0%** |
| 6 moves, no Laka rule | never | 0% / 0% |

The Laka rule is worth about one extra move of lookahead. The same answer (four moves plus
the Laka rule never loses, three moves plus the Laka rule can) holds whether a fully blocked
player loses or draws.

**Teaching principle:** *Before every move, check that your opponent cannot make a line in
their next moves, and never let your stone on the Laka get trapped so that it must leave.
Two moves of care avoids three losses in four; four moves of care is a guarantee.*

### How telo games are lost: every pattern

Every position in which the side to move loses at once (whatever it plays, the opponent
completes a line next turn, or it has no move), classified by mechanism
([telo-patterns.txt](results/telo-patterns.txt), with diagrams of each;
[telo-patterns-rows.txt](results/telo-patterns-rows.txt) for the back-row start). There are
six patterns, in three families. *Proven.*

| Pattern | Empty-board start | Back-row start |
| --- | --- | --- |
| **Threat 1. Out of reach**: the opponent threatens one line and none of your stones can reach the empty point | 4,088 | 846 |
| **Threat 2. Double threat**: two lines threatened at once | 448 | 152 |
| **Forced exit 1. From the Laka**: your only movable stone is on b2; it must leave and the opponent steps in | 608 | 116 |
| **Forced exit 2. From an edge midpoint** (a2, b1, c2, b3) | 112 | 12 |
| **Forced exit 3. From a corner** | 112 | 4 |
| **Blockade**: no legal move at all (a loss under the default rule) | 512 | 24 |

How a forced exit works: there is no threat yet, but only one of your stones can move, and
whichever way it goes, the opponent moves a stone into the point it left and completes a line.
The edge and corner exits are the same trap as the Laka exit on another point. They are rarer
because a point on the edge lies on fewer lines, and they often use an opponent stone that has
not moved yet: stepping into the vacated point is what makes it count. Example (edge midpoint,
White to move): White a2, b1, c1; Black a1 (not yet moved), b2, c2. White's only legal move is
a2-a3, and Black answers a1-a2, completing a2-b2-c2.

Every lost position, followed with best play to its end, finishes in one of these patterns.
Threats (out of reach or double) end most deep losses; the forced exits are short traps,
within four plies of the end.

In simulated games where a careful loser resists to the end, the winner holds the Laka in
62–74% of final positions. So the Laka is central to winning even when the final blow is
not a forced Laka exit.

**Teaching principle:** *Know the six endings. Before each move ask: can my opponent threaten a
line I cannot reach, or two at once? After my move, will only one of my stones be able to move?
If so, that stone will have to leave its point and the opponent may step in.*

### Does looking ahead plus knowing the patterns guarantee a draw?

The lookahead test above, run again for both starts, with three levels of pattern knowledge:
none, the Laka exit (avoid positions where only the Laka stone can move), and any exit (avoid
positions where only one stone can move). "Can lose" is exhaustive over every game the player
can reach; the rates are against perfect play, choosing at random among accepted moves
([telo-lookahead-all.txt](results/telo-lookahead-all.txt), shortest lost games included).

| Looks ahead | Empty board: can lose? (White / Black loss rate) | Back rows: can lose? (White / Black loss rate) |
| --- | --- | --- |
| 2 moves | yes (22% / 27%) | yes (70% / 71%) |
| 2 moves + Laka exit | yes (8% / 12%) | yes (50% / 53%) |
| 2 moves + any exit | yes (4% / 6%) | yes (27% / 45%) |
| 3 moves | yes (6% / 8%) | yes (58% / 52%) |
| 3 moves + Laka exit | yes (2.4% / 2.5%) | yes (0% / 1.4%) |
| 3 moves + any exit | yes (0.2% / 0.8%) | yes, but only on rare lines (0% / 0% in 5,000 games each) |
| 4 moves | yes (2% / 4%) | yes (24% / 40%) |
| **4 moves + Laka exit** | **never** | **never** |

So the statement is very nearly right on the back-row start: three moves of lookahead plus
avoiding every forced exit loses only in exceptional lines, which random play never found in
10,000 games. It is not a guarantee. The shortest exception (White, back rows): 1. a1-a2
a3-b2 2. b1-a1 b2-c2 3. c1-b1 c2-c1 4. a1-b2 b3-a3 5. b2-a1 c3-b2, and Black wins with the
line a3-b2-c1. White's 3. c1-b1 walks into a trap 11 plies deep, beyond a three-move horizon,
and no forced exit warns of it. Four moves plus the Laka exit is a guarantee on both starts.
Without lookahead the back-row game is far more dangerous than the placement game: looking
only two moves ahead loses most games. *Proven.*

### Worked example: Heritiana against level 3

1. @b1 @a2 2. @b3 @b2 3. @c3 @c1 4. c3-c2 b2-a3 5. b3-b2 a2-a1 6. b2-a2 a1-b2
7. a2-a1? (Black can now win in two moves) b2-c3? (misses it) 8. b1-b2 a3-a2 9. b2-b3 a2-a3
10. a1-b1 a3-b2 11. b3-a3 b2-a1 12. a3-b2 a1-a2 13. b1-a1 c1-b1 14. b2-b3 b1-b2
15. b3-a3 c3-b3? (the losing move: White now wins in two moves) 16. c2-c3! (every Black move
now takes the stone off the Laka) b2-b1 17. a3-b2, line a1-b2-c3.

Black's losing move lost to a threat only two moves deep, so a two-move lookahead would have
saved it. The ending is the forced Laka exit in its pure form.

## Endgames (tablebases)

Tables now reach **9 stones in dimy** (1.6 billion positions) and **6 stones in Sivy**
([tablebase-dimy-9.txt](results/tablebase-dimy-9.txt), [tablebase-sivy-6.txt](results/tablebase-sivy-6.txt)).
With the proof search on top of them, every dimy position tested from real games with 10 or
more stones was solved exactly ([dimy-exact.md](results/dimy-exact.md)).

The 9×5 tables reproduce the published figures exactly: with 2 stones each, the side to move
wins 57.0%, draws 35.2% and loses 7.7% of positions (Schadd et al. 2008: 57.0 / 35.2 / 7.8).
This validates the move generator and the tables.

Most positions in those tables allow an immediate capture. The figures that matter to players
are for **calm positions**, where neither side can capture right now (side to move first):

| Material | Dimy 5×5 win / draw / loss | Sivy 9×5 win / draw / loss |
| --- | --- | --- |
| 2 v 1 | 98.0 / 1.7 / 0.2 | 97.4 / 2.5 / 0.0 |
| 2 v 2 | 40.1 / 48.8 / 11.2 | 29.4 / 61.5 / 9.2 |
| 3 v 2 | 89.4 / 9.9 / 0.7 | 75.8 / 23.9 / 0.2 |
| 2 v 3 | 6.5 / 32.3 / 61.2 | 1.8 / 49.5 / 48.7 |
| 3 v 3 | 55.6 / 25.3 / 19.2 | |
| 4 v 3 | 86.4 / 11.3 / 2.3 | |
| 3 v 4 | 24.2 / 25.6 / 50.2 | |

Principles:

- **One extra stone usually wins a small ending**, more surely on the small board. *Proven.*
- **Having the move matters**: with equal material the side to move wins far more often than
  it loses (2 v 2 Sivy: 29% against 9%). *Proven.*
- **The defender should hold strong points.** In calm Sivy 3 v 2, the attacker wins 83–88%
  when the defender has no stone on a strong point, but only 56–67% when the defender has
  both stones on strong points. In dimy 3 v 3, the side to move wins 64% when none of the
  opponent's stones stand on strong points and 29% when all three do. *Proven.*
- **Lone stones belong in the middle.** In 1 v 1 Sivy, the side to move wins 64% with its
  stone on e3 and 16% from a corner. *Proven.*

## Middlegame and openings (self-play)

What predicts the final result, from 3.0 million sampled positions (linear model of the score;
effect per standard deviation, Sivy depth 4, middlegame):

| Feature | Effect |
| --- | --- |
| Material (stones ahead) | +0.38 |
| Our stones the opponent could capture next | -0.21 |
| Largest capture available now | +0.19 |
| Their stones we can capture | +0.14 |
| Stones on the edge (ours minus theirs) | -0.07 |
| Legal moves, strong points | about 0 |

Exposure, meaning the stones that can be captured next move (yours or the opponent's), is the
strongest predictor after material in five of the six runs (in dimy at depth 4 the opponent's largest available capture
takes that place; confirmed on new games, see the last section). The point-value tables fitted from the games put the most valuable points
near the centre and the least valuable on the edges and corners, on both boards, from the
middlegame on ([self-play reports](results/)). Opening point values mostly reflect particular
opening lines and are not reliable.

### Engine matches that test the principles

Paired games from the same random openings, each side playing both colours, depth 4.

| Change to the engine's evaluation | Board | Games | Score | Elo |
| --- | --- | --- | --- | --- |
| Penalise edge stones (10 per stone) | Sivy | 400 | 67.6% | +128 ± 29 |
| Penalise edge stones (10 per stone) | Sivy (other openings, older engine) | 400 | 65.1% | +108 ± 32 |
| Point table fitted from self-play, half strength | Sivy | 400 | 61.4% | +80 ± 31 |
| Penalise exposed stones (20 per stone) | Sivy | 400 | 54.2% | +30 ± 29 |
| No strong-point bonus | Sivy | 400 | 43.4% | -46 ± 30 |
| Penalise edge stones (10 per stone) | dimy | 600 | 55.2% | +36 ± 26 |
| Point table fitted from self-play, quarter strength | dimy | 600 | 56.8% | +47 ± 27 |
| No strong-point bonus | dimy | 600 | 45.5% | -31 ± 27 |

### First moves

Opening tables (first move, results, best and worst replies) from all 3.8 million self-play games, by depth (including 1,000,000 Sivy games at depth 3 and 258,721 at depth 4, most of them played on Heritiana's laptop): [openings.md](results/openings.md). The app's opening explorer uses the same 258,721 Sivy depth-4 games. The games themselves stay private; only totals are published.

Deep engine searches of every first move (240 seconds each, [first-moves.txt](results/first-moves.txt))
and the depth-4 self-play agree with each other and with the published solution of Schadd et al.

**Fanoron-tsivy** (score for Black after White's first move, in hundredths of a stone; negative
favours White):

| First move | Deep search | Depth | White score in depth-4 self-play (258,721 games) |
| --- | --- | --- | --- |
| d3-e3A | -4 | 14 | 0.826 |
| f2-e3A | -8 | 14 | 0.759 |
| d2-e3A | +70 | 13 | 0.434 |
| d3-e3W | +69 | 14 | 0.354 |
| e2-e3A | +71 | 17 | 0.348 |

d3-e3A and f2-e3A keep the balance; the other three give Black about two thirds of a stone.
With 14 times more depth-4 games the gap is clearer: f2-e3A rose from 0.659 (18,721 games) to
0.759, and the three weaker moves all score 0.35-0.43. Among those three the order is not
settled: in the 258,721 games e2-e3A (0.348) and d3-e3W (0.354) are level, so e2-e3A is not
"worst".
Schadd et al. proved d3-e3A and f2-e3A to be draws; their preliminary results suggest e2-e3A
is a win for Black, and they could not decide d2-e3A and d3-e3W ("a win for Black or a draw").
*Confirmed* at depth 4 and by deep search for d3-e3A and f2-e3A; *Rejected* for any further
ranking, and for depth 5–6 self-play (see the last section).

**Fanoron-dimy is a draw, and b2-c3A is White's only first move that does not lose.**
c2-c3A, d2-c3A, b3-c3A and b3-c3W are all **proven losses** for White. The engine's proof
search on 7-stone endgame tables settles this in about a second ([dimy-exact.md](results/dimy-exact.md));
it agrees with Schadd et al. (5×5 is a draw). b2-c3A also scores 0.878 for White in depth-4
self-play while the other first moves lose almost every game. *Proven.*

## What is not settled yet

- The self-play statistics at low depth mostly describe weak play; first-move rankings change
  with depth. Stronger, longer runs (depth 6 and up) should follow.
- The value of exposure in the evaluation at equal thinking time, since it costs search speed.
- Vela games were not studied.

## Patterns that swing the game (Fanoron-dimy and Fanoron-tsivy)

Every legal move of sampled positions from self-play games was scored by the engine
(`fanorona-engine study shots`: depth 10 on 5×5, depth 6 on 9×5), and the moves that win or lose
three stones or more were sorted by mechanism with [patterns.py](patterns.py)
([patterns-dimy-sivy.txt](results/patterns-dimy-sivy.txt)). Balanced positions only: material
within one stone, at least 6 stones (9,051 dimy, 12,210 Sivy). Tested on new games on
12 December: the Sivy rows are *Confirmed*; the dimy rows were *not reproduced* (details in the
last section).

| Pattern | Fanoron-dimy | Fanoron-tsivy |
| --- | --- | --- |
| **Stepping into a chain**: the moved stone is captured where it lands and the chain goes on (share of moves losing 3+ stones) | 69% | 78% |
| **Open door**: the refuting chain passes through the point the stone left | 15% | 15% |
| **Bait** (sacrifice lure) refutes the losing move | 0.7% | 3% |
| **Bait** among positions with a single winning move (3+ stones) | 25% (38 of 39 take the capturing stone back) | rare at depth 6 |
| **Greedy capture**: the unique biggest capture loses 3+ stones | 26% | 5.5% |

**More Sivy baits (2026-12-06).** The same scoring at depth 6 on 2,200 of the new laptop games
(depth 4, 21,891 balanced positions; [patterns-sivy-d4.txt](results/patterns-sivy-d4.txt)): 33
positions with a single move that wins 3+ stones, 4 of them baits (12%), all four taking back the
stone that made the forced capture. A looser search (best move offers a stone, the forced capture is
answered by a chain of 3+, and the next best move is at least 1.5 stones worse) found 10 Sivy baits,
most of them late in the game with 3 to 6 stones a side, where a bait often wins outright. Four
became new Learn puzzles (bait-sivy-2 to bait-sivy-5). Sivy baits stay much rarer than dimy baits
(12% against 25% of single winning moves). The Sivy figure (4 of 33) was *Confirmed* on
new games; the dimy figure of 25% was *Rejected*: it did not reproduce (1.1% in new games).

Taught in the app's Learn section, part "Patterns to watch" (puzzles checked by the rules test
with a material search). Positions come from the private self-play games; only single positions
are published, not the games.

## Tests of the Observed findings (12 December 2026)

Every finding tagged *Observed* above was tested again, with new games (seeds 20261211 to
20261218, none from the earlier runs), larger engine matches, and exact table checks where they
apply. One script runs all of it: [verify_observed.sh](verify_observed.sh), with
[verify_openings.py](verify_openings.py), [verify_exposure.py](verify_exposure.py) and
[verify_exact.py](verify_exact.py); the swing statistics use [patterns.py](patterns.py) as
before. The raw reports are the `verify-*.txt` files in [results/](results/). The engine
gained two commands for this: `study tb-moves` and `study solve-moves` (exact value of every
move of sampled positions, from the endgame tables and the proof search on top of them).

| Finding | Result |
| --- | --- |
| Exposure is the strongest predictor after material (five of six runs) | **Confirmed** as a predictor. As an engine rule: helps a shallow Sivy search only |
| Sivy first moves match the published solution | **Confirmed** for d3-e3A and f2-e3A being the best two at depth 4 and in deep search. **Rejected** for the rest of the ranking and for depth 5–6 |
| Swing patterns in balanced positions with at least 6 stones | Sivy rows **Confirmed**; dimy rows **not reproduced** |
| Single winning move is often a bait (dimy 25%) | **Rejected**: 1.1% in new games; exact tables give 3.6% in 6–7 stone endings |
| Greedy capture is the losing move (dimy 26%, Sivy 5.5%) | **Open**: dimy 42% (29–58%) on 40 positions; Sivy 10% (6–17%) |

The finding the request called "the Telo finding seen in five of six self-play runs" is the
exposure finding (summary point 4): it is about dimy and Sivy self-play, not Fanoron-telo. The
telo results above are all *Proven* and need no test.

### 1. Exposure (summary point 4)

*Prediction, new games.* Same linear model as the earlier reports, effect per standard
deviation, 200 bootstraps over whole games
([verify-exposure-regression.txt](results/verify-exposure-regression.txt)). Middlegame:

| Run (new games) | Material | Our stones capturable | Their stones capturable |
| --- | --- | --- | --- |
| Sivy depth 2, 6,917 positions | +0.287 | -0.230 (3rd) | +0.288 (ties material for 1st) |
| Sivy depth 4, 3,702 positions | +0.320 (1st in 100% of bootstraps) | -0.214 (2nd) | +0.171 (3rd) |
| dimy depth 2, 10,591 positions | +0.249 | -0.234 | +0.235 |

In all three, exposure is in the top three and in two of them level with material. Counting the
six earlier reports (exposure second in Sivy depth 1, 2, 4 and dimy depth 1, 2, but only fourth
in dimy depth 4), it is in the top three in 8 of 9 runs. One caution: a stone the side to move
can capture now is partly a move that is available, so some of this is who is to play.

*Does it help an engine?* Paired matches (same random 4-ply openings, both colours), the
current default engine against the same engine with an exposure penalty
([verify-exposure-matches.txt](results/verify-exposure-matches.txt),
[verify-exposure-shallow.txt](results/verify-exposure-shallow.txt)):

| Board | Depth | Penalty per exposed stone | Games | Elo |
| --- | --- | --- | --- | --- |
| Sivy | 1 | 20 | 1,600 | +32 ± 15 |
| Sivy | 2 | 20 | 1,600 | +22 ± 12 |
| Sivy | 4 | 10 / 20 / 40 | 1,600 each | +2 / +2 / -1 (± 13) |
| dimy | 1 | 20 | 1,600 | +2 ± 16 |
| dimy | 2 | 20 | 1,600 | +1 ± 15 |
| dimy | 4 | 15 / 40 | 1,200 each | +1 / +2 (± 18) |
| Sivy (control) | 4 | 300 | 400 | -102 ± 27 (a far too large weight loses, so the setting is applied) |

The earlier +30 ± 29 for Sivy depth 4 is within noise of the new +2 ± 13. Reading: a search that
looks one or two moves ahead gains from the penalty on Sivy, because it cannot see the capture
itself; a search of four moves already sees it. On 5×5 nothing is gained even at depth 1. The
advice "leave none hanging" is therefore supported for short-sighted play on the large board;
whether it helps a human is still **Open**, since no human-like player was tested.

### 2. Sivy first moves against Schadd et al.

New Sivy games, one random first move, then engine play with noise 30 (95% intervals by
bootstrap over games; [verify-openings.txt](results/verify-openings.txt),
[verify-openings-depth.txt](results/verify-openings-depth.txt)). White score:

| First move | Depth 4 (6,000 games) | Depth 5 (1,500) | Depth 6 (1,500) | Published (Schadd et al.) |
| --- | --- | --- | --- | --- |
| d3-e3A | **0.815** (0.796–0.833) | **0.725** | 0.432 | draw (proven) |
| f2-e3A | **0.725** (0.705–0.744) | 0.516 | **0.619** | draw (proven) |
| d2-e3A | 0.407 | 0.478 | 0.607 | undecided |
| e2-e3A | 0.406 | 0.493 | 0.469 | preliminary: Black wins |
| d3-e3W | 0.334 | 0.189 | 0.427 | undecided |

- At depth 4 both proven draws score above all three other moves in 100% of bootstraps; this
  reproduces the earlier table (0.814 and 0.659 then). The deep searches
  ([first-moves.txt](results/first-moves.txt)) agree: d3-e3A -4 and f2-e3A -8 against about +70 for the rest.
- The rest of the order is not stable. e2-e3A is **not** the worst: it ties d2-e3A at depth 4,
  with d3-e3W lowest (e2-e3A is lowest in 0% of bootstraps), and at depth 6 it is third.
- At depth 5 only d3-e3A is clearly first (both draws above the rest in 68%); at depth 6, d3-e3A
  falls to fourth (0.432) and the top two are not the two proven draws (0% of bootstraps).
  Self-play scores describe how the engine at that depth exploits a first move, so they are
  not a proxy for the game-theoretic value, which the existing deep-search column and
  the proof already provide. The 40–80% draw rates at depth 6 show games drifting to
  the no-capture limit, so scores compress toward 0.5.
- So **d2-e3A and d3-e3W stay undecided** (no test here can settle them, and the paper does
  not), and the self-play ranking should not be used to say which of the weaker moves loses.

### 3. Swing patterns in balanced positions (the "at least 6 stones" table)

The table counts balanced positions (material within one stone, at least 6 stones). New games,
the same scoring depths (10 on 5×5, 6 on 9×5), every 10th position
([verify-patterns.txt](results/verify-patterns.txt)):

| | Sivy old | Sivy new (16,017 positions) | dimy old | dimy new (1,470 / 804 / 339 positions) |
| --- | --- | --- | --- | --- |
| Stepping into a chain | 78% | **75%** | 69% | 41% / 32% / 49% |
| Open door (through the vacated point) | 15% | **14%** | 15% | 9% / 7% / 12% |
| Bait refutes the losing move | 3% | 1.4% | 0.7% | 1.7% / 0.7% / 4.0% |
| Moves losing 3+ stones that are "deeper" (no clean pattern) | 18% | 23% | 30% | 56% / 67% / 45% |

(The three dimy columns are 6,000 new depth-4 games, 5,000 new depth-2 games, and 3,000 of the
committed depth-4 games.) The Sivy mechanism shares reproduce within a few points; "stepping
into a chain" stays the dominant way to lose 3+ stones there. In dimy it is still the largest named
pattern, but the mix differs from the earlier table: in two of the three samples the
"deeper" class is larger than stepping into a chain. The earlier dimy sample came from
games that are no longer identified, and new dimy games are short (33 plies on average), so
balanced positions with 6+ stones are three to six times fewer than the 9,051 of the old
table; the dimy rows are **not reproduced** and stay a description of one sample.

### 4. Single winning move and bait

Engine-scored, new games (positions with exactly one move winning 3+ stones):

| | Old | New |
| --- | --- | --- |
| dimy: single winning moves that are baits | 39 of 159 (24.5%, 18.5–31.8%) | 2 of 125, 0 of 49, 0 of 25 (2 of 199 = 1.0%) in the three samples above; one more deeper bait in each of the last two |
| Sivy: single winning moves that are baits | 4 of 33 (12%) in 2,200 laptop games | 4 of 33 (12.1%, 4.8–27.3%) |

The dimy 25% does not reproduce in any of three new samples (1.1%, 0.3–4.1%, for the two
new-game samples together) and is **Rejected** as a general rate. The Sivy 12% is
**Confirmed**, with the caveat that 33 positions is a small sample.

Exact check ([verify-exact.txt](results/verify-exact.txt)): dimy positions with 6 to 7 stones
are solved exactly by the 7-stone tables. Of 14,415 balanced positions from the new depth-2
games, 590 (4.1%) have exactly one winning move, and that move is a sacrifice (every reply
captures more than it did) in 3.6% (2.3–5.4%) and quiet (captures nothing) in 87.8%. Positions
with 8 to 12 stones, solved by the proof search, gave 14 single-winning-move positions with 1
sacrifice, but 191 of 411 positions were not provable in the node limit, so those figures are
biased toward easy positions and prove little. The exact tables cannot reach middlegame
positions, where the engine-scored baits were said to occur, so this supports only the endgame
part: baits are rare among winning moves there.

Greedy capture (the unique biggest capture loses 3+ stones): dimy 17 of 40 (42.5%, 28.5–57.8%)
in new games against 13 of 50 (26.0%); Sivy 12 of 119 (10.1%, 5.9–16.8%) against 12 of 219
(5.5%, 3.2–9.3%). The samples are too small to separate the old and new figures, so this one
stays **Open**; in the exact 6–7 stone tables the unique biggest capture was not a best move
in 4.8% (20 of 417).

### What could still be done

- Depth-6 and deeper first-move runs with 10,000+ games each, to see whether the ranking
  settles (it did not between depth 4 and 6).
- A much larger dimy sample of balanced positions (about 10^5 games at depth 1–2), to tell
  whether the old bait figure came from weaker games.
- Exposure against human-like players, or at equal thinking time.
