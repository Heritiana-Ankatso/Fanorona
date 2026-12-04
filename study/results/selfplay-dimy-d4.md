## dimy: depth 4

20,000 games. White wins 20.3%, draws 0.7%, Black wins 79.0%. Average length 23.8 plies (median 21).

| How games ended | Share |
| --- | --- |
| 0-1 capture | 79.0% |
| 1-0 capture | 20.3% |
| 1/2-1/2 repetition | 0.7% |
| 1/2-1/2 no-capture-limit | 0.0% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 3,970 | 86.8% | 2.0% | 11.2% | 0.878 |
| b3-c3A | 4,013 | 7.6% | 0.6% | 91.8% | 0.079 |
| d2-c3A | 4,069 | 4.1% | 0.5% | 95.4% | 0.043 |
| c2-c3A | 3,939 | 3.6% | 0.4% | 96.0% | 0.038 |
| b3-c3W | 4,009 | 0.0% | 0.0% | 100.0% | 0.000 |

### Positions

142,457 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (17-24 stones) |  | 0.94 | 0.70 | 0.54 | 0.16 |  |  |  |  |
| middlegame (9-16) | 0.06 | 0.60 | 0.34 | 0.36 | 0.76 | 0.86 | 0.61 | 1.00 |  |
| endgame (8 or fewer) | 0.00 | 0.01 | 0.04 | 0.06 | 0.55 | 0.96 | 0.99 | 1.00 | 1.00 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (17-24 stones)**, 24,483 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| their stones we can capture | -0.256 | -0.450 |
| our stones they could capture | +0.184 | +0.392 |
| stones on strong points (ours minus theirs) | -0.178 | -0.268 |
| largest capture available to us now | +0.139 | +0.194 |
| largest capture they would have | -0.089 | -0.138 |
| stones on the edge (ours minus theirs) | -0.084 | -0.074 |
| material (stones ahead) | -0.024 | -0.021 |
| legal moves (ours minus theirs if it were their turn) | -0.000 | -0.001 |

**middlegame (9-16)**, 19,435 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.272 | +0.489 |
| largest capture they would have | -0.135 | -0.211 |
| stones on strong points (ours minus theirs) | -0.088 | -0.170 |
| stones on the edge (ours minus theirs) | -0.099 | -0.154 |
| largest capture available to us now | +0.089 | +0.153 |
| our stones they could capture | +0.043 | +0.100 |
| legal moves (ours minus theirs if it were their turn) | +0.010 | +0.052 |
| their stones we can capture | +0.019 | +0.050 |

**endgame (8 or fewer)**, 98,539 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.216 | +0.410 |
| our stones they could capture | -0.127 | -0.108 |
| largest capture available to us now | +0.197 | +0.100 |
| largest capture they would have | +0.100 | +0.081 |
| stones on the edge (ours minus theirs) | -0.056 | -0.071 |
| legal moves (ours minus theirs if it were their turn) | +0.008 | +0.057 |
| their stones we can capture | -0.035 | -0.020 |
| stones on strong points (ours minus theirs) | +0.009 | +0.014 |

**Point values, opening (17-24 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -350 | +192 | +38 | +192 | -350 |
| 4 | -699 | -346 | +1102 | -346 | -699 |
| 3 | -27 | +72 | -314 | +72 | -27 |
| 2 | +519 | -373 | +168 | -373 | +519 |
| 1 | -187 | +542 | +322 | +542 | -187 |

**Point values, middlegame (9-16)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -226 | +93 | +75 | +93 | -226 |
| 4 | -94 | +6 | +73 | +6 | -94 |
| 3 | -65 | +26 | -147 | +26 | -65 |
| 2 | -110 | +131 | +372 | +131 | -110 |
| 1 | -70 | +116 | +12 | +116 | -70 |

**Point values, endgame (8 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e |
| --- | --- | --- | --- | --- | --- |
| 5 | -21 | -19 | +25 | -19 | -21 |
| 4 | -87 | +65 | +16 | +65 | -87 |
| 3 | -21 | +13 | +154 | +13 | -21 |
| 2 | -86 | +68 | +48 | +68 | -86 |
| 1 | -46 | +14 | -3 | +14 | -46 |

### Capture habits

In 61,173 sampled capturing moves, the engine chose the largest available capture 70.2% of the time. Chains: 30.1% of captures took more than one step (average 1.48 steps). Approach steps were 61.1% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 1.6 stones on average against the largest option.

