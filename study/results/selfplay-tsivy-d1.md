## tsivy: depth 1

1,000,000 games. White wins 35.2%, draws 20.8%, Black wins 44.0%. Average length 89.2 plies (median 78).

| How games ended | Share |
| --- | --- |
| 0-1 capture | 44.0% |
| 1-0 capture | 35.2% |
| 1/2-1/2 no-capture-limit | 12.8% |
| 1/2-1/2 repetition | 8.0% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 200,396 | 59.1% | 20.8% | 20.1% | 0.695 |
| d3-e3A | 200,501 | 42.9% | 28.8% | 28.3% | 0.573 |
| e2-e3A | 200,068 | 46.1% | 22.0% | 31.8% | 0.572 |
| f2-e3A | 199,435 | 16.2% | 18.2% | 65.6% | 0.253 |
| d3-e3W | 199,600 | 11.5% | 14.3% | 74.1% | 0.187 |

Most played replies (top 10 by games), score for White:

| Line | Games | White score |
| --- | --- | --- |
| d3-e3A f4-f3A | 200,501 | 0.573 |
| e2-e3A f4-e5W-e4A | 200,068 | 0.572 |
| d3-e3W d4-c3A-d3A | 199,600 | 0.187 |
| f2-e3A c3-d4W-c5W | 199,435 | 0.253 |
| d2-e3A f3-f4W-g5W | 104,562 | 0.865 |
| d2-e3A e5-f4A | 60,652 | 0.525 |
| d2-e3A c3-d2A | 35,182 | 0.483 |

### Positions

891,266 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (31-44 stones) | 0.38 | 0.50 | 0.48 | 0.56 | 0.44 | 0.52 |  |  |  |
| middlegame (13-30) | 0.18 | 0.27 | 0.46 | 0.43 | 0.68 | 0.73 | 0.80 | 0.89 | 0.84 |
| endgame (12 or fewer) | 0.10 | 0.12 | 0.19 | 0.27 | 0.51 | 0.74 | 0.83 | 0.88 | 0.91 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (31-44 stones)**, 62,020 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.083 | +0.094 |
| stones on strong points (ours minus theirs) | -0.065 | -0.091 |
| their stones we can capture | -0.020 | -0.076 |
| legal moves (ours minus theirs if it were their turn) | +0.007 | +0.065 |
| our stones they could capture | +0.017 | +0.064 |
| stones on the edge (ours minus theirs) | -0.052 | -0.051 |
| largest capture available to us now | +0.016 | +0.037 |
| largest capture they would have | -0.007 | -0.017 |

**middlegame (13-30)**, 116,978 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.100 | +0.391 |
| their stones we can capture | +0.032 | +0.137 |
| our stones they could capture | -0.030 | -0.111 |
| stones on strong points (ours minus theirs) | -0.035 | -0.108 |
| stones on the edge (ours minus theirs) | -0.032 | -0.069 |
| legal moves (ours minus theirs if it were their turn) | +0.001 | +0.019 |
| largest capture they would have | +0.009 | +0.018 |
| largest capture available to us now | +0.005 | +0.010 |

**endgame (12 or fewer)**, 712,268 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.106 | +0.311 |
| largest capture available to us now | +0.123 | +0.050 |
| legal moves (ours minus theirs if it were their turn) | +0.003 | +0.041 |
| stones on the edge (ours minus theirs) | -0.021 | -0.038 |
| stones on strong points (ours minus theirs) | -0.010 | -0.026 |
| our stones they could capture | -0.026 | -0.014 |
| their stones we can capture | -0.017 | -0.008 |
| largest capture they would have | -0.013 | -0.006 |

**Point values, opening (31-44 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -19 | -255 | +62 | -96 | +29 | -96 | +62 | -255 | -19 |
| 4 | +12 | +155 | -160 | +16 | +160 | +16 | -160 | +155 | +12 |
| 3 | +38 | -5 | -108 | +100 | +20 | +100 | -108 | -5 | +38 |
| 2 | +122 | -4 | -147 | -34 | +109 | -34 | -147 | -4 | +122 |
| 1 | +132 | -172 | +79 | +56 | +136 | +56 | +79 | -172 | +132 |

**Point values, middlegame (13-30)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -37 | -28 | -10 | -25 | -59 | -25 | -10 | -28 | -37 |
| 4 | +2 | +12 | +29 | +8 | +31 | +8 | +29 | +12 | +2 |
| 3 | -11 | +64 | -16 | +64 | -44 | +64 | -16 | +64 | -11 |
| 2 | +11 | +2 | +30 | -11 | +57 | -11 | +30 | +2 | +11 |
| 1 | -32 | -8 | +4 | -27 | -26 | -27 | +4 | -8 | -32 |

**Point values, endgame (12 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -21 | -23 | -10 | -23 | -13 | -23 | -10 | -23 | -21 |
| 4 | -13 | +10 | +19 | +11 | +10 | +11 | +19 | +10 | -13 |
| 3 | -5 | +35 | +24 | +26 | +15 | +26 | +24 | +35 | -5 |
| 2 | -11 | +9 | +20 | +10 | +9 | +10 | +20 | +9 | -11 |
| 1 | -23 | -12 | -9 | -17 | -14 | -17 | -9 | -12 | -23 |

### Capture habits

In 183,283 sampled capturing moves, the engine chose the largest available capture 47.4% of the time. Chains: 36.6% of captures took more than one step (average 1.56 steps). Approach steps were 58.5% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 2.7 stones on average against the largest option.

