## tsivy: depth 2

200,000 games. White wins 41.3%, draws 4.1%, Black wins 54.6%. Average length 66.6 plies (median 53).

| How games ended | Share |
| --- | --- |
| 0-1 capture | 54.6% |
| 1-0 capture | 41.3% |
| 1/2-1/2 no-capture-limit | 3.2% |
| 1/2-1/2 repetition | 0.9% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 40,130 | 54.0% | 2.8% | 43.2% | 0.554 |
| d3-e3A | 39,873 | 47.6% | 6.3% | 46.0% | 0.508 |
| f2-e3A | 40,055 | 40.1% | 4.2% | 55.7% | 0.422 |
| d3-e3W | 39,937 | 38.4% | 5.2% | 56.4% | 0.410 |
| e2-e3A | 40,005 | 26.1% | 2.3% | 71.6% | 0.272 |

Most played replies (top 10 by games), score for White:

| Line | Games | White score |
| --- | --- | --- |
| e2-e3A f4-e5W | 40,005 | 0.272 |
| d3-e3W d4-c3A-d3A | 39,937 | 0.410 |
| d3-e3A c3-d3A | 24,154 | 0.498 |
| d3-e3A f4-f3A | 15,719 | 0.523 |
| f2-e3A c3-d4W-c5W | 13,833 | 0.418 |
| f2-e3A d5-d4A-c5W | 13,195 | 0.769 |
| f2-e3A d5-d4A | 13,027 | 0.076 |
| d2-e3A g4-g5W-f4A-g3A | 11,399 | 0.711 |
| d2-e3A e5-f4A | 10,975 | 0.491 |
| d2-e3A f3-f4W-g5W | 7,023 | 0.827 |

### Positions

666,717 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (31-44 stones) | 0.61 | 0.45 | 0.56 | 0.46 | 0.44 | 0.52 | 0.39 |  |  |
| middlegame (13-30) | 0.38 | 0.49 | 0.48 | 0.53 | 0.50 | 0.59 | 0.75 | 0.76 | 0.68 |
| endgame (12 or fewer) | 0.01 | 0.04 | 0.09 | 0.20 | 0.51 | 0.83 | 0.92 | 0.97 | 0.99 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (31-44 stones)**, 47,116 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| stones on strong points (ours minus theirs) | -0.062 | -0.085 |
| largest capture they would have | +0.033 | +0.073 |
| legal moves (ours minus theirs if it were their turn) | +0.007 | +0.070 |
| their stones we can capture | -0.010 | -0.039 |
| our stones they could capture | -0.008 | -0.031 |
| material (stones ahead) | +0.021 | +0.028 |
| stones on the edge (ours minus theirs) | +0.016 | +0.014 |
| largest capture available to us now | -0.002 | -0.005 |

**middlegame (13-30)**, 65,072 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.099 | +0.254 |
| their stones we can capture | +0.046 | +0.218 |
| our stones they could capture | -0.040 | -0.148 |
| stones on the edge (ours minus theirs) | -0.021 | -0.055 |
| largest capture available to us now | +0.008 | +0.020 |
| stones on strong points (ours minus theirs) | -0.006 | -0.013 |
| legal moves (ours minus theirs if it were their turn) | -0.001 | -0.012 |
| largest capture they would have | -0.004 | -0.009 |

**endgame (12 or fewer)**, 554,529 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.153 | +0.324 |
| stones on the edge (ours minus theirs) | -0.040 | -0.062 |
| largest capture available to us now | +0.113 | +0.045 |
| legal moves (ours minus theirs if it were their turn) | +0.003 | +0.040 |
| our stones they could capture | -0.043 | -0.027 |
| their stones we can capture | +0.043 | +0.021 |
| largest capture they would have | -0.033 | -0.019 |
| stones on strong points (ours minus theirs) | +0.005 | +0.010 |

**Point values, opening (31-44 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | +6 | -115 | -73 | -24 | -142 | -24 | -73 | -115 | +6 |
| 4 | -117 | -155 | +909 | -86 | -727 | -86 | +909 | -155 | -117 |
| 3 | +120 | -41 | -53 | -26 | -135 | -26 | -53 | -41 | +120 |
| 2 | -65 | -344 | +718 | -135 | -724 | -135 | +718 | -344 | -65 |
| 1 | +235 | +207 | +77 | -125 | -96 | -125 | +77 | +207 | +235 |

**Point values, middlegame (13-30)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -67 | +71 | -26 | -44 | -4 | -44 | -26 | +71 | -67 |
| 4 | -63 | -54 | +10 | +5 | +45 | +5 | +10 | -54 | -63 |
| 3 | +14 | +71 | +54 | +141 | -23 | +141 | +54 | +71 | +14 |
| 2 | -55 | -49 | +1 | +37 | +50 | +37 | +1 | -49 | -55 |
| 1 | -72 | +65 | -19 | -36 | -36 | -36 | -19 | +65 | -72 |

**Point values, endgame (12 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -27 | -39 | -9 | -27 | +3 | -27 | -9 | -39 | -27 |
| 4 | -52 | +8 | +22 | +40 | +40 | +40 | +22 | +8 | -52 |
| 3 | -29 | +16 | +45 | +50 | +54 | +50 | +45 | +16 | -29 |
| 2 | -45 | +7 | +21 | +40 | +39 | +40 | +21 | +7 | -45 |
| 1 | -28 | -28 | -11 | -22 | -0 | -22 | -11 | -28 | -28 |

### Capture habits

In 159,268 sampled capturing moves, the engine chose the largest available capture 64.0% of the time. Chains: 36.2% of captures took more than one step (average 1.74 steps). Approach steps were 55.4% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 2.3 stones on average against the largest option.

