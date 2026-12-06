# Opening statistics from 3.8 million self-play games

First move chosen at random; later moves by the engine at fixed depth with a little randomness. Low depths describe weak play: compare with the deep searches in FINDINGS.md.

## Fanoron-dimy

### Depth 1 (1,000,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 200,257 | 39.5% | 17.6% | 42.9% | 0.483 |
| d2-c3A | 200,053 | 40.4% | 9.7% | 49.9% | 0.452 |
| b3-c3W | 199,254 | 12.5% | 4.6% | 82.9% | 0.148 |
| c2-c3A | 200,774 | 1.8% | 3.4% | 94.9% | 0.035 |
| b3-c3A | 199,662 | 2.4% | 1.6% | 96.0% | 0.032 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| b2-c3A | c5-d4A | 0.356 | d3-d4W-e5W | 0.713 |
| d2-c3A | b5-b4A | 0.452 | b5-b4A | 0.452 |
| b3-c3W | a4-a3A-b3A | 0.000 | a4-a3A | 0.292 |
| c2-c3A | d4-c5W-c4A | 0.035 | d4-c5W-c4A | 0.035 |
| b3-c3A | d4-d3A | 0.004 | b4-b3A | 0.090 |

### Depth 2 (200,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 40,016 | 57.5% | 1.3% | 41.2% | 0.582 |
| b3-c3W | 40,084 | 48.1% | 0.8% | 51.1% | 0.485 |
| b3-c3A | 40,024 | 37.4% | 1.2% | 61.4% | 0.380 |
| d2-c3A | 39,813 | 12.5% | 0.3% | 87.2% | 0.126 |
| c2-c3A | 40,063 | 4.2% | 0.1% | 95.7% | 0.042 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| b2-c3A | c5-d4A | 0.202 | d3-d4W | 0.811 |
| b3-c3W | a4-a3A-b3A | 0.485 | a4-a3A-b3A | 0.485 |
| b3-c3A | d4-d3A | 0.380 | d4-d3A | 0.380 |
| d2-c3A | b5-b4A-a5W | 0.126 | b5-b4A-a5W | 0.126 |
| c2-c3A | d4-c5W-c4A | 0.042 | d4-c5W-c4A | 0.042 |

### Depth 4 (20,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| b2-c3A | 3,970 | 86.8% | 2.0% | 11.2% | 0.878 |
| b3-c3A | 4,013 | 7.6% | 0.6% | 91.8% | 0.079 |
| d2-c3A | 4,069 | 4.1% | 0.5% | 95.4% | 0.043 |
| c2-c3A | 3,939 | 3.6% | 0.4% | 96.0% | 0.038 |
| b3-c3W | 4,009 | 0.0% | 0.0% | 100.0% | 0.000 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| b2-c3A | c5-d4A | 0.437 | e4-e5W | 0.973 |
| b3-c3A | b4-b3A | 0.079 | b4-b3A | 0.079 |
| d2-c3A | b5-b4A-a5W | 0.001 | b5-b4A | 0.088 |
| c2-c3A | d4-c5W-c4A | 0.038 | d4-c5W-c4A | 0.038 |
| b3-c3W | b4-b3A | 0.000 | b4-b3A | 0.000 |


## Sivy

### Depth 1 (1,000,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 200,396 | 59.1% | 20.8% | 20.1% | 0.695 |
| d3-e3A | 200,501 | 42.9% | 28.8% | 28.3% | 0.573 |
| e2-e3A | 200,068 | 46.1% | 22.0% | 31.8% | 0.572 |
| f2-e3A | 199,435 | 16.2% | 18.2% | 65.6% | 0.253 |
| d3-e3W | 199,600 | 11.5% | 14.3% | 74.1% | 0.187 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| d2-e3A | c3-d2A | 0.483 | f3-f4W-g5W | 0.865 |
| d3-e3A | f4-f3A | 0.573 | f4-f3A | 0.573 |
| e2-e3A | f4-e5W-e4A | 0.572 | f4-e5W-e4A | 0.572 |
| f2-e3A | c3-d4W-c5W | 0.253 | c3-d4W-c5W | 0.253 |
| d3-e3W | d4-c3A-d3A | 0.187 | d4-c3A-d3A | 0.187 |

### Depth 2 (200,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 40,130 | 54.0% | 2.8% | 43.2% | 0.554 |
| d3-e3A | 39,873 | 47.6% | 6.3% | 46.0% | 0.508 |
| f2-e3A | 40,055 | 40.1% | 4.2% | 55.7% | 0.422 |
| d3-e3W | 39,937 | 38.4% | 5.2% | 56.4% | 0.410 |
| e2-e3A | 40,005 | 26.1% | 2.3% | 71.6% | 0.272 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| d2-e3A | g4-g5W-f4A | 0.114 | f3-f4W | 0.867 |
| d3-e3A | c3-d3A | 0.498 | f4-f3A | 0.523 |
| f2-e3A | d5-d4A | 0.076 | d5-d4A-c5W | 0.769 |
| d3-e3W | d4-c3A-d3A | 0.410 | d4-c3A-d3A | 0.410 |
| e2-e3A | f4-e5W | 0.272 | f4-e5W | 0.272 |

### Depth 3 (200,000 games)

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 40,136 | 45.0% | 44.4% | 10.7% | 0.672 |
| d3-e3A | 39,797 | 34.8% | 48.2% | 16.9% | 0.590 |
| d3-e3W | 39,912 | 18.6% | 40.1% | 41.3% | 0.386 |
| f2-e3A | 39,756 | 22.0% | 27.3% | 50.6% | 0.357 |
| e2-e3A | 40,399 | 2.4% | 14.8% | 82.8% | 0.098 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| d2-e3A | g4-g5W-f4A-g3A | 0.670 | g4-g5W-f4A | 0.672 |
| d3-e3A | f4-f3A | 0.588 | c3-d3A | 0.643 |
| d3-e3W | d4-c3A | 0.372 | b4-c3A | 0.522 |
| f2-e3A | d5-d4A | 0.327 | c3-d4W | 0.646 |
| e2-e3A | f4-e5W | 0.098 | f4-e5W | 0.098 |

### Depth 3, second run (1,000,000 games)

Run on a laptop, 2026-12-06 (the games stay private; only these totals are published). Same ranking and scores as the 200,000-game run above, within a percentage point: the depth-3 picture is stable.

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d2-e3A | 200,496 | 44.4% | 44.8% | 10.8% | 0.668 |
| d3-e3A | 199,888 | 34.6% | 48.4% | 16.9% | 0.588 |
| d3-e3W | 199,491 | 18.2% | 40.1% | 41.7% | 0.383 |
| f2-e3A | 200,311 | 22.0% | 27.6% | 50.3% | 0.358 |
| e2-e3A | 199,814 | 2.2% | 14.6% | 83.2% | 0.095 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| d2-e3A | g4-g5W-f4A-g3A | 0.658 | g4-g5W-f4A | 0.671 |
| d3-e3A | f4-f3A | 0.588 | c3-d3A | 0.626 |
| d3-e3W | d4-c3A | 0.370 | b4-c3A | 0.507 |
| f2-e3A | d5-d4A | 0.329 | c3-d4W | 0.635 |
| e2-e3A | f4-e5W | 0.095 | f4-e5W | 0.095 |

### Depth 4 (258,721 games)

18,721 games from the cloud study plus 240,000 played on a laptop on 2026-12-06 (the games stay private; only these totals are published). The laptop games end in a draw more often (by the 50-move rule or repetition), but the ranking of first moves is the same in both sets. With 14 times more games, f2-e3A is now clearly good for White (0.759, was 0.659), and Black's best defence against d2-e3A is h4-g5W-f4A (0.262).

| First move | Games | White wins | Draws | Black wins | White score |
| --- | --- | --- | --- | --- | --- |
| d3-e3A | 51,459 | 72.5% | 20.0% | 7.4% | 0.826 |
| f2-e3A | 51,986 | 64.0% | 23.8% | 12.2% | 0.759 |
| d2-e3A | 51,989 | 5.7% | 75.3% | 19.0% | 0.434 |
| d3-e3W | 51,540 | 3.8% | 63.3% | 33.0% | 0.354 |
| e2-e3A | 51,747 | 7.6% | 54.3% | 38.1% | 0.348 |

Best and worst replies (at least 200 games), score for White:

| First move | Best reply for Black | Score | Worst reply for Black | Score |
| --- | --- | --- | --- | --- |
| d3-e3A | f4-f3A | 0.182 | d4-d3A | 0.830 |
| f2-e3A | d5-d4A | 0.758 | c3-d4W-c5W | 0.767 |
| d2-e3A | h4-g5W-f4A | 0.262 | f3-f4W-g5W | 0.915 |
| d3-e3W | d4-d3A-c3W | 0.354 | d4-d3A-c3W | 0.354 |
| e2-e3A | f4-e5W | 0.348 | f4-e5W | 0.348 |
