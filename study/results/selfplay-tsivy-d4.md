## tsivy: depth 4 (18,721 of 20,000 games finished in the time limit)

18,721 games. White wins 32.2%, draws 38.8%, Black wins 29.0%. Average length 120.1 plies (median 111).

| How games ended | Share |
| --- | --- |
| 1/2-1/2 no-capture-limit | 37.4% |
| 1-0 capture | 32.2% |
| 0-1 capture | 29.0% |
| 1/2-1/2 repetition | 1.3% |

### First moves (the first move of each game is chosen at random)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d3-e3A | 3,696 | 77.5% | 7.7% | 14.8% | 0.814 |
| f2-e3A | 3,774 | 57.2% | 17.5% | 25.3% | 0.659 |
| d2-e3A | 3,794 | 10.2% | 78.9% | 10.9% | 0.497 |
| d3-e3W | 3,752 | 6.6% | 54.7% | 38.6% | 0.340 |
| e2-e3A | 3,705 | 10.1% | 34.1% | 55.8% | 0.271 |

Most played replies (top 10 by games), score for White:

| Line | Games | White score |
| --- | --- | --- |
| d3-e3W d4-d3A-c3W | 3,752 | 0.340 |
| e2-e3A f4-e5W | 3,705 | 0.271 |
| d2-e3A e5-f4A-g5W | 3,564 | 0.470 |
| d3-e3A d4-d3A | 3,393 | 0.870 |
| f2-e3A d5-d4A | 2,445 | 0.611 |
| f2-e3A c3-d4W-c5W | 1,329 | 0.747 |
| d3-e3A f4-f3A | 303 | 0.178 |
| d2-e3A f3-f4W-g5W | 230 | 0.915 |

### Positions

673,431 sampled positions (the side to move's view).

Average final score of the side to move by material difference (stones ahead) and phase:

| Phase | -4 | -3 | -2 | -1 | +0 | +1 | +2 | +3 | +4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| opening (31-44 stones) |  | 0.25 | 0.50 | 0.47 | 0.51 |  |  |  |  |
| middlegame (13-30) | 0.33 | 0.36 | 0.19 | 0.39 | 0.52 | 0.63 | 0.84 | 0.91 |  |
| endgame (12 or fewer) | 0.05 | 0.12 | 0.17 | 0.36 | 0.50 | 0.65 | 0.85 | 0.89 | 0.95 |

Material is counted before the side to move plays, so in the opening and middlegame, where a capture is almost always available, the side to move is effectively ahead by its pending capture.

### What predicts the result

**opening (31-44 stones)**, 24,744 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| legal moves (ours minus theirs if it were their turn) | +0.007 | +0.093 |
| material (stones ahead) | -0.047 | -0.086 |
| stones on strong points (ours minus theirs) | +0.051 | +0.068 |
| their stones we can capture | +0.012 | +0.056 |
| largest capture available to us now | -0.018 | -0.051 |
| our stones they could capture | -0.013 | -0.048 |
| largest capture they would have | -0.019 | -0.039 |
| stones on the edge (ours minus theirs) | +0.005 | +0.005 |

**middlegame (13-30)**, 66,023 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.164 | +0.384 |
| our stones they could capture | -0.057 | -0.210 |
| largest capture available to us now | +0.090 | +0.189 |
| their stones we can capture | +0.033 | +0.143 |
| stones on the edge (ours minus theirs) | -0.044 | -0.074 |
| legal moves (ours minus theirs if it were their turn) | +0.004 | +0.038 |
| stones on strong points (ours minus theirs) | -0.012 | -0.025 |
| largest capture they would have | -0.005 | -0.009 |

**endgame (12 or fewer)**, 582,664 positions. Linear model of the final score (0 = loss, 1 = win); effect = change in expected score per unit, and per standard deviation:

| Feature | Per unit | Per s.d. |
| --- | --- | --- |
| material (stones ahead) | +0.126 | +0.200 |
| largest capture available to us now | +0.151 | +0.040 |
| stones on the edge (ours minus theirs) | -0.029 | -0.040 |
| legal moves (ours minus theirs if it were their turn) | +0.003 | +0.034 |
| our stones they could capture | -0.030 | -0.013 |
| largest capture they would have | -0.024 | -0.010 |
| stones on strong points (ours minus theirs) | +0.003 | +0.005 |
| their stones we can capture | -0.003 | -0.001 |

**Point values, opening (31-44 stones)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | +421 | -254 | -758 | +135 | +1413 | +135 | -758 | -254 | +421 |
| 4 | -254 | +487 | -89 | -121 | +918 | -121 | -89 | +487 | -254 |
| 3 | -819 | -55 | -373 | +523 | +295 | +523 | -373 | -55 | -819 |
| 2 | -120 | +295 | +549 | -139 | +210 | -139 | +549 | +295 | -120 |
| 1 | -205 | +112 | -412 | -343 | +8 | -343 | -412 | +112 | -205 |

**Point values, middlegame (13-30)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -19 | -20 | -50 | -40 | -17 | -40 | -50 | -20 | -19 |
| 4 | +14 | +42 | +11 | +54 | +17 | +54 | +11 | +42 | +14 |
| 3 | -46 | +27 | +39 | -35 | +224 | -35 | +39 | +27 | -46 |
| 2 | +40 | +33 | +53 | -19 | +16 | -19 | +53 | +33 | +40 |
| 1 | -29 | -11 | -48 | -84 | -61 | -84 | -48 | -11 | -29 |

**Point values, endgame (12 or fewer)**: change in expected score (x1000) for having one of our stones on the point rather than an average point, own side at the bottom, mirror-averaged:

| | a | b | c | d | e | f | g | h | i |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | -11 | -36 | -16 | -33 | -2 | -33 | -16 | -36 | -11 |
| 4 | -21 | +4 | +25 | +41 | +53 | +41 | +25 | +4 | -21 |
| 3 | -6 | -4 | +20 | +4 | +25 | +4 | +20 | -4 | -6 |
| 2 | -17 | +5 | +26 | +40 | +53 | +40 | +26 | +5 | -17 |
| 1 | -10 | -31 | -15 | -30 | -1 | -30 | -15 | -31 | -10 |

### Capture habits

In 82,877 sampled capturing moves, the engine chose the largest available capture 74.0% of the time. Chains: 36.6% of captures took more than one step (average 1.75 steps). Approach steps were 52.3% of capturing steps, withdrawal the rest.

When it did not take the largest capture, it gave up 2.3 stones on average against the largest option.

