## dimy: depth 1

1,000,000 games. White wins 19.3%, draws 7.4%, Black wins 73.3%. Average length 31.7 plies (median 22).

| How games ended | Share |
| --- | --- |
| 0-1 capture | 73.3% |
| 1-0 capture | 19.3% |
| 1/2-1/2 repetition | 6.8% |
| 1/2-1/2 no-capture-limit | 0.5% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 200,257 | 39.5% | 17.6% | 42.9% | 0.483 |
| d2-c3A | 200,053 | 40.4% | 9.7% | 49.9% | 0.452 |
| b3-c3W | 199,254 | 12.5% | 4.6% | 82.9% | 0.148 |
| c2-c3A | 200,774 | 1.8% | 3.4% | 94.9% | 0.035 |
| b3-c3A | 199,662 | 2.4% | 1.6% | 96.0% | 0.032 |

Most played replies (top 10 by games), score for White:

| Line | Games | White score |
| --- | --- | --- |
| c2-c3A d4-c5W-c4A | 200,774 | 0.035 |
| d2-c3A b5-b4A | 200,053 | 0.452 |
| b3-c3A d4-d3A | 134,099 | 0.004 |
| b2-c3A c5-d4A | 129,077 | 0.356 |
| b3-c3W a4-a3A | 100,980 | 0.292 |
| b3-c3W a4-a3A-b3A | 98,274 | 0.000 |
| b2-c3A d3-d4W-e5W | 71,180 | 0.713 |
| b3-c3A b4-b3A | 65,563 | 0.090 |

### Positions

317,042 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (17-24 stones) |  | 0.97 | 0.53 | 0.53 | 0.38 | 0.40 |  |  |  |
| middlegame (9-16) | 0.08 | 0.31 | 0.53 | 0.44 | 0.67 | 0.64 | 1.00 | 0.99 |  |
| endgame (8 or fewer) | 0.02 | 0.07 | 0.11 | 0.21 | 0.51 | 0.82 | 0.93 | 0.99 | 1.00 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (17-24 stones)**, 48,602 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| stones on strong points (ours minus theirs) | -0.245 | -0.291 |
| largest capture available to us now | +0.078 | +0.108 |
| material (stones ahead) | +0.091 | +0.082 |
| legal moves (ours minus theirs if it were their turn) | -0.011 | -0.069 |
| their stones we can capture | -0.025 | -0.052 |
| stones on the edge (ours minus theirs) | +0.050 | +0.034 |
| largest capture they would have | -0.018 | -0.025 |
| our stones they could capture | -0.010 | -0.022 |

**middlegame (9-16)**, 33,831 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.116 | +0.204 |
| their stones we can capture | +0.074 | +0.180 |
| stones on strong points (ours minus theirs) | -0.067 | -0.100 |
| our stones they could capture | -0.047 | -0.090 |
| legal moves (ours minus theirs if it were their turn) | +0.011 | +0.068 |
| largest capture they would have | -0.036 | -0.053 |
| stones on the edge (ours minus theirs) | +0.029 | +0.037 |
| largest capture available to us now | +0.012 | +0.020 |

**endgame (8 or fewer)**, 234,609 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.156 | +0.274 |
| largest capture available to us now | +0.195 | +0.100 |
| legal moves (ours minus theirs if it were their turn) | +0.010 | +0.072 |
| stones on strong points (ours minus theirs) | -0.017 | -0.026 |
| their stones we can capture | -0.041 | -0.024 |
| stones on the edge (ours minus theirs) | -0.018 | -0.023 |
| largest capture they would have | -0.039 | -0.019 |
| our stones they could capture | -0.016 | -0.009 |

**Point values, opening (17-24 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -174 | +413 | -129 | +413 | -174 |
| 4 | +198 | -207 | -121 | -207 | +198 |
| 3 | -282 | +13 | -208 | +13 | -282 |
| 2 | +122 | -310 | +93 | -310 | +122 |
| 1 | +256 | +337 | -366 | +337 | +256 |

**Point values, middlegame (9-16)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -20 | +108 | -167 | +108 | -20 |
| 4 | +77 | -72 | -36 | -72 | +77 |
| 3 | -22 | +129 | +95 | +129 | -22 |
| 2 | +77 | -121 | +22 | -121 | +77 |
| 1 | -99 | +84 | -198 | +84 | -99 |

**Point values, endgame (8 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -38 | -33 | -5 | -33 | -38 |
| 4 | -24 | +22 | +40 | +22 | -24 |
| 3 | -13 | +21 | +157 | +21 | -13 |
| 2 | -7 | +12 | +45 | +12 | -7 |
| 1 | -38 | -17 | -9 | -17 | -38 |

### Capture habits

In 106,787 sampled capturing moves, the engine chose the largest available capture 55.9% of the time. Chains: 35.1% of captures took more than one step (average 1.50 steps). Approach steps were 59.6% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 1.7 stones on average against the largest option.

