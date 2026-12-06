# Learn Fanorona

<!-- Generated from apps/web/src/learn/content.ts by apps/web/test/learn.test.ts (UPDATE_LEARN=1 npm test). Edit the content file, not this one. -->

A guide to the three Fanorona games, from the first rules to strategy. The same lessons, with boards you can step through and puzzles you can play, are in the app under **Learn**: <https://heritiana-ankatso.github.io/Fanorona/learn.html>.

Boards are drawn from White's side: `W` is a white stone, `B` a black stone, `.` an empty point. In Fanoron-telo a lowercase `w` or `b` is a stone that has not moved since it was placed.

## Contents

- **Start here**
  - [The three games](#welcome): What Fanorona is and how this guide works.
  - [Board, Laka and notation](#board): Points, lines, strong points, Laka be and Laka kely, and how moves are written.
- **Fanoron-telo**
  - [Rules of Fanoron-telo](#telo-rules): Place three stones, then move them to make three in a row.
  - [Six ways to win](#telo-patterns): Every way a telo game is lost: two threats, three forced exits, and the blockade.
  - [How far ahead to look](#telo-lookahead): Four moves of care and the Laka check: you cannot lose, on either start.
  - [A whole game, explained](#telo-game): Heritiana against level 3, with the mistakes marked.
- **Fanoron-dimy and Fanoron-tsivy**
  - [Moving and capturing](#capture-rules): Approach, withdrawal, and why you must capture.
  - [Capture chains](#chains): Keep capturing with the same stone, with two limits.
  - [How a game ends, and vela](#game-end): Winning, draws, and the vela handicap game.
  - [Fanoron-dimy openings](#dimy-start): Only one first move holds for White.
  - [Fanoron-tsivy openings](#sivy-start): Two balanced first moves.
- **Patterns to watch**
  - [Patterns that swing the game](#patterns): The few shapes behind most big wins and losses of stones.
  - [The bait: sacrifice to lure](#pattern-bait): Offer a stone; the forced capture walks into your chain.
  - [Stepping into a chain](#pattern-step-in): The most common way to lose three stones at once.
  - [The greedy capture](#pattern-greedy): The biggest capture is often not the best one.
- **Strategy**
  - [Middlegame principles](#middlegame): Edges, Laka kely and hanging stones.
  - [Endings](#endings): One extra stone usually wins.
  - [How to improve](#practice): A practice plan with the app.

## Start here

<a id="welcome"></a>

### The three games

Fanorona is the board game of Madagascar. It is played on a board of lines: stones stand on the points where the lines meet and move along the lines. There are three games, all played on the same kind of board in three sizes:

- **Fanoron-telo** (three): a 3 × 3 board with three stones each. Like noughts and crosses, but the stones then move. The first game children learn.
- **Fanoron-dimy** (five): a 5 × 5 board with 12 stones each, and the same capturing rules as the big game.
- **Fanoron-tsivy** (nine), *Sivy* for short: the 9 × 5 board with 22 stones each. This is the main game.

```
3  . . .
2  . . .
1  . . .
   a b c
```

*Fanoron-telo: an empty 3 × 3 board.*

```
5  B B B B B
4  B B B B B
3  B W . B W
2  W W W W W
1  W W W W W
   a b c d e
```

*Fanoron-dimy at the start.*

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W B W . B W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

*Fanoron-tsivy at the start.*

The guide goes from the first rules to strategy. Boards with arrows below them can be stepped through. Boards marked **Your move** are puzzles: play the move on the board. Strategy advice comes from the project's strategy study, where every claim is checked by computer: the telo game is solved completely, and the endings of the larger games are solved up to 5 or 7 stones.

> **Tip.** Start with Fanoron-telo if you are new. It teaches the board and the idea of looking ahead in a few minutes.

<a id="board"></a>

### Board, Laka and notation

Every point is joined to its neighbours across and up and down. Every second point also has **diagonal lines**: these are the *strong points*, because a stone there can move in eight directions instead of four. On every board the corners and the centre are strong points.

```
5  B . . . .
4  . . . . .
3  . B . . .
2  . . . W .
1  . . . . .
   a b c d e
```

*White's stone on d2 is on a strong point, a Laka kely: it can step in eight directions. Black's stone on b3 is on a weak point: only four.* (Points marked: d2, b3.)

In Fanoron-telo the centre point `b2` is called the **Laka**. Fanoron-dimy and Fanoron-tsivy have two kinds of Laka:

- **Laka be** (the big Laka): the centre of the board, `c3` in Fanoron-dimy and `e3` in Fanoron-tsivy. It is the only empty point at the start, so the first move is always into the Laka be.
- **Laka kely** (the small Laka): every other strong point. Around it the lines look just like around the Laka be, so a stone there has the same freedom to move and capture locally.

**Names of points.** Files are lettered from the left (a, b, c, ...) and ranks numbered from White's side (1 at the bottom). White plays from the bottom and always moves first.

**Writing moves.** A move is written as the points the stone passes through: `f2-e3`. A capture adds **A** for approach or **W** for withdrawal: `f2-e3A`. A capture chain lists every point: `c1-c2A-d2A`. In Fanoron-telo a placed stone is written with @: `@b2`.

**Counting moves.** As in chess, a *move* is one turn by each player: move 15 is White's 15th turn and Black's reply. `15. b3-a3 c3-b3` means White played b3-a3 and Black answered c3-b3; `15...c3-b3` is Black's half of move 15 alone.

## Fanoron-telo

<a id="telo-rules"></a>

### Rules of Fanoron-telo

Each player has three stones. The board starts empty.

1. **Placing.** White places a stone on any empty point, then Black, until all six stones are on the board.
2. **Moving.** Then players take turns moving one of their stones one step along a line to an empty neighbouring point. Diagonal steps are only possible along the drawn diagonals (through the corners and the Laka).
3. **Winning.** Make three in a row on any line: a row, a column or one of the two diagonals. All three stones must have **moved** since they were placed: a line of freshly placed stones does not count.

```
3  . . w
2  b w b
1  w . b
   a b c
```

*White's stones stand on the a1-b2-c3 diagonal, but none has moved yet (a dashed ring marks a stone that has not moved), so it is not a win. White must now move a stone, and the line breaks.*

A player who cannot move loses. This can happen when all three stones are hemmed in. (Rule options in New game can make it a draw, or a loss for the player who blocked.) A position that comes back three times is a draw, and so is a game where each player has made 30 moves without a line.

**Your move** (White to play): White to move: make three in a row.

```
3  . B .
2  B W W
1  W . B
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Look at the diagonal through the Laka.

Answer: **c2-c3**. Right: a1-b2-c3, three moved stones on the diagonal.

</details>

> **Tip.** Variant: in the **back-row start** (rule option in New game), White begins on a1-b1-c1 and Black on a3-b3-c3, with no placing. The starting rows do not count as lines until the stones have moved.

<a id="telo-patterns"></a>

### Six ways to win

Fanoron-telo is solved: with best play on both sides it is a **draw**, from the first placement on. So games are won by mistakes. The study took every position in which the player to move is already lost (whatever they play, the opponent finishes next turn) and sorted them by how they are lost. There are exactly **six patterns**, in three families, and every lost game ends in one of them:

*Positions where the player to move loses at once, by pattern.*

| Pattern | Lost positions, empty board | Back-row start |
| --- | --- | --- |
| **Threat out of reach**: one line is threatened, and none of your stones can get to the empty point | 4,088 | 846 |
| **Double threat**: two lines are threatened at once | 448 | 152 |
| **Forced exit from the Laka**: only your stone on b2 can move, and the opponent steps in behind it | 608 | 116 |
| **Forced exit from an edge point** (a2, b1, c2 or b3) | 112 | 12 |
| **Forced exit from a corner** | 112 | 4 |
| **Blockade**: you have no legal move at all | 512 | 24 |

The puzzles below show each pattern from the winner's side: play the move that sets it up.

**1. Threat out of reach.** The simplest win: threaten a line where the empty point is out of the opponent's reach. A stone can only block by stepping onto the empty point, so check which enemy stones are next to it.

**Your move** (White to play): White to move: make a threat that Black cannot stop.

```
3  . W B
2  . W W
1  . B B
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Look at the row a2-b2-c2. Which black stones could reach a2?

Answer: **b3-a3**. Now a2 completes a2-b2-c2, and no black stone stands next to a2. Black cannot block it.

</details>

**2. Double threat.** Threaten two lines at once: the opponent can block only one. The Laka is on four of the eight lines, so a stone moving into it often makes two threats.

**Your move** (White to play): White to move: threaten two lines at once.

```
3  B . W
2  B . B
1  . W W
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Which empty point lies on two lines that already hold a white stone?

Answer: **c1-b2**. Into the Laka: White now threatens a1 (diagonal a1-b2-c3) and b3 (column b1-b2-b3). Black can stop only one.

</details>

**3. Forced exit.** No threat is needed. If only **one** of the opponent's stones can move, it must leave its point, and you step into the point it left to complete a line. It works on three kinds of point, the Laka, an edge point and a corner, and it often uses a stone of yours that has not moved yet: stepping in is what makes it count.

```
3  W B .
2  B B W
1  W . .
   a b c
```

*Forced exit from the Laka, from Heritiana's game after 15...c3-b3. Step through.*

**16. c2-c3 b2-b1 17. a3-b2**

- 16. c2-c3: White closes c3. Black's stones on a2 and b3 are boxed in, so only the Laka stone can move.
- 16...b2-b1: Black must leave the Laka.
- 17. a3-b2: White steps in: a1-b2-c3, three in a row.

Final position:

```
3  . B W
2  B W .
1  W B .
   a b c
```

**Your move** (White to play): White to move: force Black's stone off the Laka and win.

```
3  W B .
2  B B W
1  W . .
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Black's stones on a2 and b3 can only move to points White can take away. Which empty point would Black's other stones use?

Answer: **c2-c3**. Exactly. After c2-c3 every Black move takes the stone off b2, and White steps in next move. The game goes on 16...b2-b1 17. a3-b2. Black had to leave the Laka, and a1-b2-c3 completes the line.

</details>

**Your move** (White to play): White to move: leave Black only one movable stone, on the edge, and win.

```
3  . . W
2  B . W
1  w B B
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Count the empty points next to each black stone after your move.

Answer: **c3-b2**. After c3-b2 Black's stones on b1 and c1 cannot move, so a2 must go to a3. Then White's unmoved a1 stone steps up to a2: a2-b2-c2, and a1 now counts as moved. The game goes on 14...a2-a3 15. a1-a2. The edge exit: Black left a2, White stepped in.

</details>

**Your move** (White to play): White to move: leave Black only one movable stone, in a corner, and win.

```
3  . . W
2  W . B
1  B w B
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Into the Laka. Which black stone still has an empty neighbour after that?

Answer: **a2-b2**. After a2-b2 only Black's a1 stone can move, to a2. Then White's unmoved b1 stone steps into the corner: a1-b2-c3. The game goes on 14...a1-a2 15. b1-a1. The corner exit: Black left a1, White stepped in.

</details>

**4. Blockade.** If the opponent has no legal move at all, they lose (under the default rule; the rule options in New game can make a blockade a draw, or a loss for the player who blocked).

**Your move** (White to play): White to move: leave Black with no legal move.

```
3  w . .
2  B W W
1  B B .
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Black's stones need empty neighbours to move. Which one empty point do they share?

Answer: **c2-c1**. Black's three stones are hemmed in: every neighbouring point is taken.

</details>

> **Tip.** Before each move, ask two questions. **Can my opponent threaten a line I cannot reach, or two lines at once?** **After my move, will only one of my stones be able to move?** If so, that stone will have to leave its point, and the opponent may step in.

**Your move** (Black to play): Black to move. Two of the four moves lose quickly. Find a safe one.

```
3  W . B
2  B B W
1  W . .
   a b c
```

<details><summary>Hint and answer</summary>

Hint: After c3-b3 or b2-b3, how many of your stones can still move? What happens after c2-c3?

Answer: **b2-b1** or **b2-c1**. Safe. Leaving the Laka of your own free will is fine here; being forced off it later is what loses. In the game Black played c3-b3 and lost to the forced Laka exit.

</details>

<a id="telo-lookahead"></a>

### How far ahead to look

How much must you calculate to never lose? The study checked every game a careful player can reach, against any opponent. The player looks N moves ahead (a move is one turn each) and refuses any move after which the opponent can force a line within that horizon. Some players also know the forced exits: either only the **Laka exit** (never let the Laka stone become your only movable stone) or **every exit** (never be left with only one movable stone).

*In brackets: how often White / Black loses against perfect play, choosing at random among the moves it accepts.*

| Looks ahead | Empty board: can it lose? | Back-row start: can it lose? |
| --- | --- | --- |
| 2 moves | yes (22% / 27%) | yes (70% / 71%) |
| 2 moves + Laka exit | yes (8% / 12%) | yes (50% / 53%) |
| 2 moves + every exit | yes (4% / 6%) | yes (27% / 45%) |
| 3 moves | yes (6% / 8%) | yes (58% / 52%) |
| 3 moves + Laka exit | yes (2.4% / 2.5%) | yes (0% / 1.4%) |
| 3 moves + every exit | yes (0.2% / 0.8%) | only in rare lines (0% in 10,000 games) |
| 4 moves | yes (2% / 4%) | yes (24% / 40%) |
| **4 moves + Laka exit** | **never** | **never** |

**Four moves of lookahead plus the Laka check is a guarantee**, on both starts and under every blockade rule.

**On the back-row start, is two or three moves plus the patterns enough?** Two moves is not: even knowing every exit, the player still loses a quarter to almost half of its games. Three moves plus avoiding every forced exit comes very close: it lost none of 10,000 random games. But it is not a guarantee, because a few deep traps exist. The shortest one:

```
3  b b b
2  . . .
1  w w w
   a b c
```

*Back-row start: a trap deeper than three moves.*

**1. a1-a2 a3-b2 2. b1-a1 b2-c2 3. c1-b1 c2-c1 4. a1-b2 b3-a3 5. b2-a1 c3-b2**

- 1...a3-b2: Black takes the Laka.
- 3. c1-b1: The mistake. It looks safe for three moves, but Black now wins by force 11 plies later.
- 5...c3-b2: Black completes a3-b2-c1.

Final position:

```
3  B . .
2  W B .
1  W W B
   a b c
```

On the back-row start, lookahead matters even more than on the empty board: a player who looks only two moves ahead loses most games against perfect play.

> **Tip.** Before every move: can my opponent make a line in their next moves? Can they trap my Laka stone so that it must leave? If either answer is yes, choose another move.

**Your move** (Black to play): Black to move and win in two moves (from Heritiana's game, after 7.a2-a1).

```
3  B . .
2  . B W
1  W w b
   a b c
```

<details><summary>Hint and answer</summary>

Hint: Find a move that leaves White only one movable stone. Black's c1 stone has not moved yet, so it must move into the line.

Answer: **a3-a2**. Yes. a3-a2 boxes in White's stones on a1 and b1, so White's only move is c2-c3, and that empties c2: c1-c2 completes a2-b2-c2. A forced exit from an edge point.

</details>

<a id="telo-game"></a>

### A whole game, explained

Heritiana (White) against the computer at level 3. Both sides make a mistake around move 7; the game is decided at move 15 by a forced Laka exit.

```
3  . . .
2  . . .
1  . . .
   a b c
```

*Heritiana against level 3. 1-0.*

An empty board. White places first. **1. @b1 @a2 2. @b3 @b2 3. @c3 @c1 4. c3-c2 b2-a3 5. b3-b2 a2-a1 6. b2-a2 a1-b2 7. a2-a1 b2-c3 8. b1-b2 a3-a2 9. b2-b3 a2-a3 10. a1-b1 a3-b2 11. b3-a3 b2-a1 12. a3-b2 a1-a2 13. b1-a1 c1-b1 14. b2-b3 b1-b2 15. b3-a3 c3-b3 16. c2-c3 b2-b1 17. a3-b2**

- 1. @b1: White places the first stone.
- 2...@b2: Black takes the Laka.
- 3...@c1: Each side has three stones. From now on stones move.
- 4. c3-c2: The first stone moves. A line counts only when all three of its stones have moved.
- 7. a2-a1: A mistake: after this, Black can win in two moves with a3-a2.
- 7...b2-c3: Black misses the win. a3-a2 would box in White's a1 and b1 stones, leaving c2-c3 as the only move, and then c1-c2 completes a2-b2-c2.
- 10...a3-b2: Black takes the Laka again.
- 14...b1-b2: Black holds the Laka, but its stones are getting crowded.
- 15...c3-b3: The losing move. It looks safe, but White now wins in two moves with a forced Laka exit.
- 16. c2-c3: Every Black move now takes the stone off the Laka: the forced Laka exit.
- 16...b2-b1: Black has to leave the centre.
- 17. a3-b2: White takes the Laka: a1-b2-c3 is three in a row of moved stones. White wins.

Final position:

```
3  . B W
2  B W .
1  W B .
   a b c
```

Black's losing move, 15...c3-b3, lost to a threat only two moves deep. Any player who looks two moves ahead would have avoided it.

## Fanoron-dimy and Fanoron-tsivy

<a id="capture-rules"></a>

### Moving and capturing

Fanoron-dimy and Fanoron-tsivy share the same rules; only the board differs. White moves first. A stone moves one step along a line to an empty neighbouring point. There are two kinds of move:

- **Capture by approach (A).** Step towards an enemy stone so that it stands on the very next point in the same direction. It is captured, and so is every enemy stone directly behind it on that line, up to the first empty point or friendly stone.
- **Capture by withdrawal (W).** Step directly away from an enemy stone that stands next to you. It is captured, with the enemy stones behind it on that line.

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W B W . B W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

*Approach: d3-e3A takes f3. The stone behind f3 is White, so the line stops there.*

**1. d3-e3A**

After the move:

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W B . W . W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W B W . B W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

*Withdrawal: the same step d3-e3 can instead take c3, the stone it moves away from.*

**1. d3-e3W**

After the move:

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W . . W B W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

When one step could capture both ways, you choose one. **Capturing is compulsory**: if any capture is possible, you must make one (but you may choose which). A move without a capture, called a *paika*, is only allowed when no capture exists.

**Your move** (White to play): White to move. Approach or withdrawal? Take as many stones as you can.

```
5  . . B . .
4  . . B . B
3  . . . . .
2  . . W . .
1  . . B . .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Both captures start with the same step. Count the stones in each line.

Answer: **c2-c3A**. Approach takes c4 and c5; withdrawal would only take c1.

</details>

<a id="chains"></a>

### Capture chains

After a capture, the same stone may capture again, and again: a **chain**. Each new step must itself be a capture, and two limits apply:

- The stone may not step **in the same direction** twice in a row.
- The stone may not return to a point it has **already visited** in this turn.

You may stop a chain whenever you like, even when another capture is available. Only the stone that started the chain may continue it.

```
5  B . . . .
4  . . B B .
3  . . B . .
2  . . . . B
1  . . W . .
   a b c d e
```

*One stone takes four: up, right, up again (not the same direction twice in a row).*

**1. c1-c2A-d2A-d3A**

After the move:

```
5  B . . . .
4  . . . . .
3  . . . W .
2  . . . . .
1  . . . . .
   a b c d e
```

**Your move** (White to play): White to move: capture all three black stones in one turn.

```
5  . . . . B
4  . . B . .
3  . . . . .
2  . . W . .
1  . . B . .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Taking c4 by approach at once looks natural, but then the chain stops at two. Start with a withdrawal.

Answer: **c2-c3W-d4A-e4W**. Withdrawal first keeps c4 on the board as a target for the last step: c2-c3W takes c1, d4A takes e5, e4W takes c4.

</details>

<a id="game-end"></a>

### How a game ends, and vela

- **Win** by capturing all the opponent's stones.
- A player who **cannot move** loses. (Rule option: a draw instead.)
- **Draw** by agreement, when the same position comes back three times, or after 50 moves each without a capture.

**Vela.** In the traditional return game, the loser of the previous game plays White and moves first. The previous winner, the *vela side*, may not capture until it is down to a few stones (7 in Fanoron-tsivy and 5 in Fanoron-dimy in the app; you can change these). While it is restricted, the vela side must leave the opponent a capture on every move, or it loses. After a game ends, the app offers to play the vela game.

> **Tip.** Several rules vary from village to village. The app keeps them as options under Rule options in New game: what happens to a blocked player, the vela counts, and a first move limited to one capture.

<a id="dimy-start"></a>

### Fanoron-dimy openings

White has five first moves in Fanoron-dimy, all into the Laka be. Deep engine searches proved three of them **lose**: Black forces a win after b3-c3W, c2-c3A and d2-c3A. b3-c3A leaves Black three stones ahead. Only **b2-c3A** holds the balance.

**Your move** (White to play): White's first move in Fanoron-dimy. Which one does not lose?

```
5  B B B B B
4  B B B B B
3  B W . B W
2  W W W W W
1  W W W W W
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: It is a diagonal step into the Laka be.

Answer: **b2-c3A**. Right: b2-c3A is the only first move that holds. It also scores best in computer self-play.

</details>

<a id="sivy-start"></a>

### Fanoron-tsivy openings

Fanoron-tsivy has been solved by computer (Schadd and others, 2008): with perfect play it is a draw. White's five first moves are not equal. Deep searches in this project agree with the published solution:

| First move | Verdict |
| --- | --- |
| d3-e3A | balanced, best in self-play |
| f2-e3A | balanced |
| d2-e3A | Black about two thirds of a stone better |
| d3-e3W | Black about two thirds of a stone better |
| e2-e3A | Black about two thirds of a stone better; probably lost |

**Your move** (White to play): White's first move in Fanoron-tsivy: play one of the two balanced moves.

```
5  B B B B B B B B B
4  B B B B B B B B B
3  B W B W . B W B W
2  W W W W W W W W W
1  W W W W W W W W W
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: One is the approach capture from the side, the other a diagonal approach from the second row.

Answer: **d3-e3A** or **f2-e3A**. Good: d3-e3A and f2-e3A keep the game balanced.

</details>

## Patterns to watch

<a id="patterns"></a>

### Patterns that swing the game

Which moves win or lose a lot of stones at once? The strategy study took about 21,000 balanced positions from computer games (Fanoron-dimy and Fanoron-tsivy), scored **every legal move** in each with the engine, and sorted out the moves that win or lose three stones or more. The same few shapes come back again and again:

*Engine depth 10 (Fanoron-dimy, 9,051 positions) and 6 (Fanoron-tsivy, 12,210 positions); material within one stone, at least 6 stones on the board.*

| Pattern | What happens | How often |
| --- | --- | --- |
| **Stepping into a chain** | A stone moves next to an enemy stone, is captured where it lands, and the capture goes on as a chain. | 69% of moves that lose 3+ stones in Fanoron-dimy, 78% in Fanoron-tsivy |
| **The bait** | A stone is offered on purpose. Capturing is compulsory, so the opponent must take it, and the capturing stone ends up where it starts your chain. | A quarter of the single winning moves in Fanoron-dimy; 3% of big losses in Fanoron-tsivy |
| **The greedy capture** | The biggest capture leaves the capturing stone, or the stones behind it, in line for a bigger capture back. | Loses 3+ stones in 26% of Fanoron-dimy positions where one capture is biggest, 5.5% in Fanoron-tsivy |
| **The open door** | Moving a stone empties its point, and the opponent's chain runs through the gap. | Part of 15% of big losses on both boards, rarely on its own |

Two rules of Fanorona make these patterns so strong. **Capturing is compulsory**: when a capture is available, the opponent cannot decline it, so you can decide where their stone goes. And **captures chain**: one stone in the wrong place costs not one stone but three, four or more.

> **Tip.** Before every move, look at the point your stone goes to and the point it leaves. Can an enemy stone capture it there and keep going? Is there a capture you are forced to make, and where will it leave your stone?

In Fanoron-telo there are no captures; its six losing patterns are in **Six ways to win**.

<a id="pattern-bait"></a>

### The bait: sacrifice to lure

Capturing is compulsory. So if you leave the opponent a capture, they **must** take it (or take another one), and you know in advance where their capturing stone will stand afterwards. If that point is next to one of your stones, you capture it back and keep going.

In the study, about a quarter of the Fanoron-dimy positions where a single move wins three stones or more were won by a bait, and in 38 of those 39 the stone that made the forced capture was itself taken in the chain.

```
5  . . . . .
4  . . . . .
3  . . . B B
2  W . . B .
1  . . . W .
   a b c d e
```

*The bait in its simplest form. White offers a stone on b2.*

White has three stones, Black three. No capture is available. **20. a2-b2 d2-c2A 21. d1-d2A-e2W-e1W**

- 20. a2-b2: White steps next to Black's d2 stone. It looks like a mistake.
- 20...d2-c2A: Black must capture: d2-c2 by approach takes b2. Black's stone now stands on c2, and d2 is empty.
- 21. d1-d2A-e2W-e1W: White steps d1-d2, taking d3 by approach, then d2-e2 withdraws from c2 (taking the stone that just captured) and e2-e1 withdraws from e3. Three stones for one, and Black has none left.

Final position:

```
5  . . . . .
4  . . . . .
3  . . . . .
2  . . . . .
1  . . . . W
   a b c d e
```

The bait does not have to be the stone you move. Moving a stone can also **uncover** another one, as here: White steps a2 away so that Black must capture a1, and the capturing stone lands on a2, where it is lost.

```
5  . . B . .
4  . . B . .
3  B . . . .
2  W . . . .
1  W . . . W
   a b c d e
```

*Uncovering a stone as bait.*

**20. a2-b2 a3-a2A 21. b2-c2W-c3A**

- 20. a2-b2: White moves away from a2, leaving a1 open to capture.
- 20...a3-a2A: Black must take it: a3-a2 by approach captures a1.
- 21. b2-c2W-c3A: White withdraws from a2 (capturing the stone that just arrived there) and then approaches up the c-file: three stones.

Final position:

```
5  . . . . .
4  . . . . .
3  . . W . .
2  . . . . .
1  . . . . W
   a b c d e
```

**Your move** (White to play): White to move: offer a stone and win three.

```
5  . . . B .
4  B . . . .
3  W . . . B
2  W . . . .
1  . . . . .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Black's a4 stone can only capture if your a3 stone moves away. Where should it go so that it can take back whatever lands on a3?

Answer: **a3-b4**. Black must capture a2 with a4-a3. Then b4-c5 withdraws from a3 (taking that stone), d4 approaches e3, and d3 withdraws from d5: all three black stones.

</details>

**Your move** (Black to play): Black to move: lure White into a four-stone chain.

```
5  . . . . .
4  B B . . .
3  B . . W .
2  W . . . .
1  . W . . W
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Which of your stones, if it moved, would leave White a capture that ends next to it?

Answer: **a3-b2**. White must take a4 with a2-a3. Then b2-c1 withdraws from a3, d1 withdraws from b1, d2 approaches d3 and c3 withdraws from e1: four stones in one turn.

</details>

**Your move** (White to play): White to move: there is no capture. Find the bait.

```
5  . B B . .
4  . B . . B
3  . . . W .
2  . . . . .
1  . W . W W
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Put a stone where Black's e4 stone has to capture it. Where will that black stone stand afterwards?

Answer: **e1-e2**. Black must take e2 with e4-e3. Then d3-c3 withdraws from e3, c4 approaches c5 and d4 withdraws from b4: three for one.

</details>

On the big board the chains get longer. Here Black gives up a stone and gets seven.

```
5  . . . B . B B B B
4  . . . . . B B B B
3  . . . . . B W B W
2  . W . . W . W W W
1  . . . W W W . W W
   a b c d e f g h i
```

*Fanoron-tsivy: a bait that opens a seven-stone chain.*

**20...f3-f2A 21. g3-f3W f4-g3A-h3W-h2A-g1W-f1A**

- 20...f3-f2A: Black captures f1 by approach and leaves f3 empty.
- 21. g3-f3W: White's best capture is g3-f3, withdrawing from h3. Its stone now stands on f3 and g3 is empty.
- 21...f4-g3A-h3W-h2A-g1W-f1A: Black's f4 stone runs through the gap: g3 (taking h2 and i1), h3 (taking f3, the stone that captured), h2 (h1), g1 (i3), f1 (e1 and d1). Seven stones.

Final position:

```
5  . . . B . B B B B
4  . . . . . . B B B
3  . . . . . . . . .
2  . W . . W B W . W
1  . . . . . B . . .
   a b c d e f g h i
```

**Your move** (White to play): Fanoron-tsivy, White to move: no capture is available. Find the move that wins four stones.

```
5  B . B . . B . . B
4  . B . . B . . . B
3  . . . . B . . W W
2  . . . . . . . W W
1  W W . . . W . . .
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: Black's i4 stone can only capture if you give it a reason. Which move both offers a stone and puts another one ready to strike?

Answer: **i3-h4**. Black must capture with i4-i3, taking i2. Then h4-g3 withdraws from i5, and the same stone goes on through f3, f4 and g4, taking e3, f5 and e4.

</details>

More Fanoron-tsivy baits, found in 258,000 games between stronger engines. Near the end of the game a bait often decides it at once.

**Your move** (White to play): Fanoron-tsivy, White to move with three stones against five. No capture is available. Win all five.

```
5  . . B . . . . . .
4  . B . . . . B . .
3  . B . . . W . W .
2  . . B . . . . W .
1  . . . . . . . . .
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: Black's g4 stone is waiting. Give it a stone to take, so that it lands next to your f3 stone.

Answer: **h2-g2**. Black must take g2 with g4-g3. Then f3-e3 withdraws from g3 (the stone that just captured), and the same stone runs on: d4 approaches c5, c4 approaches b4, c3 approaches c2 and d3 withdraws from b3. All five black stones in one turn.

</details>

**Your move** (Black to play): Fanoron-tsivy, Black to move. Offer a stone and win five.

```
5  . . . . . . B B B
4  . . . . . . . . .
3  B . . . . W . . .
2  . . . W W . W W .
1  . B . . . . W . W
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: White's d2 stone can capture by withdrawing, if you give it something to take. Where would it land, and which of your stones is waiting there?

Answer: **b1-c1**. White must take c1 with d2-e3, withdrawing. Then g5-f4 approaches e3 (the stone that just captured), f4-g3 approaches h2 and i1, and g3-g4 withdraws from g2 and g1: five stones for one.

</details>

**Your move** (White to play): Fanoron-tsivy, White to move, six stones each. Give one stone and take four.

```
5  . . B . . . . . B
4  . . B B B . . . .
3  . . . . . . . B .
2  . . . . . . W . W
1  W . W . W . W . .
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: Black's h3 stone can capture only if one of your stones comes within reach. Offer it one so that it lands next to your g2 stone.

Answer: **g1-h1**. Black must take h1 with h3-h2. Then g2-f2 withdraws from h2, f2-e3 approaches d4 and c5, and e3-e2 withdraws from e4: four stones for one.

</details>

**Your move** (White to play): Fanoron-tsivy, White to move. No capture is available. Find the bait that wins three.

```
5  . B . . . . . B .
4  . B . . . . . . .
3  . W . . . . . . .
2  . W . . B . . . .
1  W . . . . . W . .
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: Black's e2 stone can only capture along row 2. Offer it a stone there, and check that your b3 stone can strike afterwards.

Answer: **b2-c2**. Black must take c2 with e2-d2. Then b3-b2 withdraws from b4 and b5, and b2-c2 approaches d2: three stones, and Black has one left.

</details>

> **Tip.** When the opponent has only one capture, you can predict exactly where their stone will land. That is the moment to look for a bait.

<a id="pattern-step-in"></a>

### Stepping into a chain

This is by far the most common big mistake. In the study, 69% of the Fanoron-dimy moves and 78% of the Fanoron-tsivy moves that lose three stones or more are punished at once by a chain that captures the stone that just moved.

```
5  . . . B B
4  . . . B .
3  . . W . .
2  . . . . .
1  W . . . W
   a b c d e
```

*A natural-looking step that loses three stones.*

**20...d4-e3 21. c3-d4A-c5W-b5W**

- 20...d4-e3: Black steps to e3. The stone is safe from a direct capture... but it empties d4 and stands in line with c3.
- 21. c3-d4A-c5W-b5W: White approaches d4 (taking e5), withdraws to c5 (taking e3, the stone that just moved), and withdraws to b5 (taking d5). Three stones.

Final position:

```
5  . W . . .
4  . . . . .
3  . . . . .
2  . . . . .
1  W . . . W
   a b c d e
```

Before you move, ask two questions about the point your stone goes to: **can an enemy stone capture it there**, by approach or by withdrawal? And **where would that capturing stone go next**? The second question is what turns one lost stone into three.

**Your move** (Black to play): Black to move. Only one move keeps all your stones. Find it.

```
5  . B B . .
4  B . B . .
3  . . W . .
2  . W . . W
1  . . . . W
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: White's c3 stone is the danger. Which move leaves it nothing to capture?

Answer: **c5-d4**. c5-d4 is safe. Every other move lets White start a chain, for example c4-b4? c3-c4 takes c5 by approach, then d4 withdraws from b4 and a4.

</details>

**Your move** (White to play): White to move. Only one move does not lose stones.

```
5  . . B B .
4  . . B . .
3  . . . B .
2  W . . W .
1  . W . W .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Black's d3 stone is waiting for your d2 stone to move. Move a stone far from it.

Answer: **a2-a3**. Right. For example d2-e3? lets d3-d2 approach d1, then withdraw from e3 and from b1: three stones.

</details>

**Your move** (White to play): Fanoron-tsivy, White to move. Only one move is safe.

```
5  . . . . . . B B .
4  . B . . . . . . .
3  . . . . B . . . .
2  . . W . . . . B .
1  W W . W . . . . .
   a b c d e f g h i
```

<details><summary>Hint and answer</summary>

Hint: Look at Black's b4 stone. Which points can it capture from, and which of your moves keeps it from reaching one with a line behind it?

Answer: **a1-a2**. Right. The natural d1-d2? loses three: b4-c3 approaches d2, then b2 approaches a1 and b3 withdraws from b1. Other moves also let a black stone start a chain.

</details>

**Your move** (White to play): White to move. Find a move that loses nothing.

```
5  . . B . .
4  . B . B .
3  . . . . .
2  . . W . .
1  . . W W .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Your c-file stones are in line. Do not give Black's b4 stone a point to land on next to them.

Answer: **c1-b1** or **d1-e1**. Safe. The tempting d1-d2 loses three: b4-c3 approaches d2, and c4 withdraws from c2 and c1.

</details>

<a id="pattern-greedy"></a>

### The greedy capture

When you have several captures, the biggest is not always the best. In the study, when one capture was bigger than all the others, it lost three stones or more in 26% of Fanoron-dimy positions and 5.5% of Fanoron-tsivy positions. The reason is always the same: after the capture, look where your stone **stops**, and which of your stones now stand in a line with an empty point next to them.

```
5  . . B . .
4  . B . . .
3  B . . . W
2  W . . . .
1  W . . . W
   a b c d e
```

*Black takes two and loses everything.*

**20...a3-a4W 21. e3-d4A-c4A**

- 20...a3-a4W: Black withdraws from a2 and takes two stones. The stone now stands on a4, in a row with b4.
- 21. e3-d4A-c4A: White approaches d4 (taking c5), then turns and approaches c4 (taking b4 and a4). Black has no stones left. Capturing e3 with c5-d4 instead would have won.

Final position:

```
5  . . . . .
4  . . W . .
3  . . . . .
2  . . . . .
1  . . . . W
   a b c d e
```

You may also **stop a chain early**. A chain that goes one step too far can leave the stone where it is captured back with interest.

**Your move** (Black to play): Black to move. The biggest capture, c3-d4W-d3A, takes three stones. Find a capture that does not lose them all back.

```
5  . B B . .
4  . . . . B
3  . . B . .
2  . W . W W
1  W . . . .
   a b c d e
```

<details><summary>Hint and answer</summary>

Hint: Where does the stone stand after the three-stone chain? Which white stone could then approach it?

Answer: **c3-d4W** or **c3-b4W-b3A**. Good. After c3-d4W-d3A, White's e2 stone answers with a chain through e3, d4, d5 and c5 that takes four stones. Stopping on d4, or going the other way, keeps the extra stone.

</details>

## Strategy

<a id="middlegame"></a>

### Middlegame principles

The strategy study played 2.4 million games between engines and tested each idea in matches: one engine using the idea against one without it. In order of strength:

1. **Keep stones off the edge.** The single most valuable idea found. An engine that avoids edge stones beats the standard engine by about 110 to 130 Elo on the 9 × 5 board and 35 to 45 Elo on 5 × 5. A stone on the edge has fewer directions to move, capture and escape in.
2. **Hold the Laka kely.** These strong points, with their diagonals, give a stone eight directions to move and capture. Removing the engine's small bonus for them costs 45 to 60 Elo.
3. **Count hanging stones.** After material, the best predictor of the result is how many of your stones the opponent could capture next move. Before each move, check what you leave hanging, and count what the opponent leaves.

> **Tip.** A quick check before every move: (1) What do I take? (2) What can the opponent take back? (3) Is my stone going to the edge?

<a id="endings"></a>

### Endings

The study solved every Fanoron-dimy position with up to 7 stones and every Fanoron-tsivy position with up to 5. In **calm** positions, where neither side can capture at once, with the side to move first:

*Percent of calm positions.*

| Stones | Fanoron-dimy win / draw / loss | Fanoron-tsivy win / draw / loss |
| --- | --- | --- |
| 2 v 1 | 98.0 / 1.7 / 0.2 | 97.4 / 2.5 / 0.0 |
| 2 v 2 | 40.1 / 48.8 / 11.2 | 29.4 / 61.5 / 9.2 |
| 3 v 2 | 89.4 / 9.9 / 0.7 | 75.8 / 23.9 / 0.2 |
| 2 v 3 | 6.5 / 32.3 / 61.2 | 1.8 / 49.5 / 48.7 |
| 3 v 3 | 55.6 / 25.3 / 19.2 |  |
| 4 v 3 | 86.4 / 11.3 / 2.3 |  |

- **One extra stone usually wins** a small ending, more surely on the small board. The old rule of thumb that you need more than three extra stones is wrong.
- **Having the move is worth a lot.** With 2 v 2 in Fanoron-tsivy, the side to move wins 29% and loses only 9%.
- **Defend from the Laka be and the Laka kely.** In calm Fanoron-tsivy 3 v 2, the attacker wins 83 to 88% when the defender has no stone on a strong point, but only 56 to 67% when both defending stones stand on strong points.
- **A lone stone belongs in the middle.** In 1 v 1 Fanoron-tsivy, the side to move wins 64% with its stone on the Laka be (e3) and 16% from a corner.

<a id="practice"></a>

### How to improve

1. Play Fanoron-telo against levels 3 to 5 until you never lose. Use the four-move check and the Laka rule.
2. Play Fanoron-dimy against the computer, starting with b2-c3A as White. The small board teaches captures and chains fast.
3. Move up to Fanoron-tsivy. Open with d3-e3A or f2-e3A.
4. After each game, press **Analyse**: the engine marks mistakes and shows the best move. Look at the move where the evaluation jumped.
5. Save your games with **Record** and import games played on a real board, so you can analyse them too.
