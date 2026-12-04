## dimy: depth 2

200,000 games. White wins 32.0%, draws 0.7%, Black wins 67.3%. Average length 27.7 plies (median 24).

| How games ended | Share |
| --- | --- |
| 0-1 capture | 67.3% |
| 1-0 capture | 32.0% |
| 1/2-1/2 repetition | 0.7% |
| 1/2-1/2 no-capture-limit | 0.0% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 40,016 | 57.5% | 1.3% | 41.2% | 0.582 |
| b3-c3W | 40,084 | 48.1% | 0.8% | 51.1% | 0.485 |
| b3-c3A | 40,024 | 37.4% | 1.2% | 61.4% | 0.380 |
| d2-c3A | 39,813 | 12.5% | 0.3% | 87.2% | 0.126 |
| c2-c3A | 40,063 | 4.2% | 0.1% | 95.7% | 0.042 |

Most played replies (top 10 by games), score for White:

| Line | Games | White score |
| --- | --- | --- |
| b3-c3W a4-a3A-b3A | 40,084 | 0.485 |
| c2-c3A d4-c5W-c4A | 40,063 | 0.042 |
| b3-c3A d4-d3A | 40,024 | 0.380 |
| d2-c3A b5-b4A-a5W | 39,813 | 0.126 |
| b2-c3A d3-d4W | 20,561 | 0.811 |
| b2-c3A d3-d4W-e5W | 16,130 | 0.369 |
| b2-c3A c5-d4A | 3,325 | 0.202 |

### Positions

276,626 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (17-24 stones) |  |  | 0.64 | 0.48 | 0.38 | 0.16 |  |  |  |
| middlegame (9-16) | 0.42 | 0.40 | 0.50 | 0.38 | 0.53 | 0.77 | 0.70 |  |  |
| endgame (8 or fewer) | 0.01 | 0.07 | 0.09 | 0.21 | 0.52 | 0.84 | 0.94 | 1.00 | 0.99 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (17-24 stones)**, 37,794 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| their stones we can capture | -0.099 | -0.208 |
| largest capture available to us now | +0.102 | +0.141 |
| largest capture they would have | -0.073 | -0.114 |
| our stones they could capture | +0.036 | +0.091 |
| legal moves (ours minus theirs if it were their turn) | -0.023 | -0.080 |
| material (stones ahead) | -0.049 | -0.044 |
| stones on strong points (ours minus theirs) | -0.016 | -0.016 |
| stones on the edge (ours minus theirs) | +0.023 | +0.015 |

**middlegame (9-16)**, 39,383 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.261 | +0.422 |
| our stones they could capture | -0.176 | -0.409 |
| their stones we can capture | +0.116 | +0.368 |
| largest capture they would have | +0.124 | +0.201 |
| stones on strong points (ours minus theirs) | -0.033 | -0.064 |
| stones on the edge (ours minus theirs) | -0.040 | -0.057 |
| largest capture available to us now | +0.006 | +0.013 |
| legal moves (ours minus theirs if it were their turn) | +0.000 | +0.003 |

**endgame (8 or fewer)**, 199,449 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.205 | +0.355 |
| largest capture available to us now | +0.217 | +0.113 |
| stones on the edge (ours minus theirs) | -0.069 | -0.092 |
| our stones they could capture | -0.068 | -0.054 |
| legal moves (ours minus theirs if it were their turn) | +0.008 | +0.052 |
| stones on strong points (ours minus theirs) | +0.002 | +0.004 |
| largest capture they would have | -0.005 | -0.003 |
| their stones we can capture | -0.002 | -0.001 |

**Point values, opening (17-24 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | +318 | +291 | -561 | +291 | +318 |
| 4 | -222 | -118 | -79 | -118 | -222 |
| 3 | +332 | -53 | -350 | -53 | +332 |
| 2 | +330 | +414 | +57 | +414 | +330 |
| 1 | -359 | -274 | -388 | -274 | -359 |

**Point values, middlegame (9-16)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -164 | -3 | +11 | -3 | -164 |
| 4 | -242 | -65 | +251 | -65 | -242 |
| 3 | +98 | +218 | +264 | +218 | +98 |
| 2 | -250 | +30 | +509 | +30 | -250 |
| 1 | -71 | -33 | -72 | -33 | -71 |

**Point values, endgame (8 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -45 | -61 | -18 | -61 | -45 |
| 4 | -65 | +58 | +50 | +58 | -65 |
| 3 | -9 | +118 | +173 | +118 | -9 |
| 2 | -40 | +44 | +50 | +44 | -40 |
| 1 | -58 | -54 | -31 | -54 | -58 |

### Capture habits

In 103,085 sampled capturing moves, the engine chose the largest available capture 67.6% of the time. Chains: 33.0% of captures took more than one step (average 1.49 steps). Approach steps were 58.1% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 1.7 stones on average against the largest option.

