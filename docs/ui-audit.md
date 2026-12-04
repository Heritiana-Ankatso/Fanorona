# Interface audit, December 2026

Audit of the web/Android app (v0.1.0) before the redesign, using a design critique and a WCAG 2.1 AA review.
Screens checked: desktop light and dark (1280 × 800), Pixel 7 mid-game, New game dialog.

## Design critique

**First impression.** The board reads as a board, but flat: plain tan rectangle, flat discs, no depth. The
eye goes to the large side panel card rather than the game. On a phone the board takes the top third and
the rest of the screen is a long panel.

| Finding | Severity | Change made |
| --- | --- | --- |
| No sense of who is playing whom; the turn is only in a sentence of text | High | Player bars above and below the board (name, colour, stones left, stones taken, active-turn highlight, thinking indicator) |
| Legal-move highlights always on (green rings on every stone that must capture, dots on destinations); chess apps make this optional | High | *Show legal moves* setting (on by default). Off: no rings or dots; illegal taps explain themselves |
| Last move barely visible (faint thick line) | Medium | Highlighted start and end points plus a thin path; captured stones shown as dashed ghosts |
| Status sentences long and repetitive ("White to move. A capture is available, so you must capture.") | Medium | Short status ("You must capture"), turn shown by the player bars |
| Board flat, too bright in dark mode | Medium | Wood gradient with grain, engraved lines, shaded stones with shadows, darker walnut board in dark mode |
| Phone: large New game button, board small, panel long | Medium | Compact top bar with icon buttons, board full width, move list as one scrolling line, icon toolbar under the board |
| Resign and Agree draw end the game with one tap, no undo | Medium | Confirmation dialog |
| No settings at all (sound, coordinates, animation, theme) | Medium | Settings dialog, saved on the device |
| Result dialog plain text | Low | Headline, reason and game summary |

What worked: clear rules dialog, readable move notation, approach/withdrawal choice already explicit.

## Accessibility (WCAG 2.1 AA)

| # | Issue | Criterion | Severity | Change made |
| --- | --- | --- | --- | --- |
| 1 | Board points not reachable by keyboard (role=button on SVG circles without focus) | 2.1.1 | Critical | Board is one focusable control: arrow keys move a cursor, Enter or Space selects; the point is announced |
| 2 | Coordinates on the board at 75 % opacity: about 3.3:1 | 1.4.3 | Major | Full-opacity coordinates, about 5.5:1 |
| 3 | Selection and capture direction shown by colour only (orange/blue rings) | 1.4.1 | Major | Approach/withdrawal buttons name the number of stones; targets also get a dashed pattern |
| 4 | Status changes announced only via one polite region mixing everything | 4.1.3 | Minor | Status stays polite and short; result announced in the dialog |
| 5 | Muted text #7a6a5a on #fffaf2: 4.9:1 (passes) but dark-mode muted on surfaces close to the limit | 1.4.3 | Minor | Muted colours raised (≥ 6:1 light, ≥ 7:1 dark) |
| 6 | Several buttons 38 px high | 2.5.5 | Minor | All controls ≥ 44 px |
| 7 | No theme control; dark mode follows the system only | — | Minor | Appearance setting: system, light, dark |

Not checked: real screen readers (TalkBack, VoiceOver); recommended before a Play Store release.
