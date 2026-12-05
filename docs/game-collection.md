# Collecting games played by people

Today the study's database is engine self-play only. Human games show how people
actually play: the openings they choose, the mistakes they make, the traps that work.
This page describes how the project gathers them.

## 1. Your games (done, in the app)

Every game played in the app is kept **on the device** in *Your games* (header button):
finished and unfinished games, with opponent, result, how it ended and the date
(`apps/web/src/history.ts`, `localStorage['fanorona.games.v1']`, at most 300 games).
The list filters by Telo / Dimy / Sivy, shows results against the computer per level,
reopens a game to review or continue it, and deletes games.

- **Save all as a file** writes one text file with every game, one record after another (PGN style).
- **Add games from a file** reads such a file back (one or many games), for example on another
  device, or games typed in from a real board. They are marked *imported* and left out of the
  player's own score. Games already saved are skipped; games that do not replay with the current
  rule options are counted, not added. `splitRecords()` in `packages/rules/src/record.ts` splits the file.

Nothing is sent anywhere.

Games from a real board can be collected the same way: play both sides in *Two players* mode
while the game is played, or type the record and add the file.

## 2. Anonymous sharing (designed, not switched on)

Opt-in only, off by default, asked once after the player's third finished game, and
switchable in Settings at any time.

What is sent for each finished game (`game.toRecord(anonymousTags(g))`, `anonymousTags()` in `history.ts`):

```
[Variant "dimy"]
[Vela "no"]
[Result "0-1"]
[White "Human"]
[Black "Computer level 3"]
[Month "2026-12"]
[Termination "resignation"]

1. b2 9A a3 3A 2. e3 7A a4 2A ... 0-1
```

Not sent: names, the exact date or time, comments, any account, device id or IP-based
location stored by us. The app version and the rule options that differ from the defaults
would be added so games can be replayed exactly.

### Draft consent text

> **Help the Fanorona study?**
> Share your finished games, anonymously, to help us learn how people play and to make
> the computer player and the lessons better.
> Only the moves, the kind of game, the result, the computer level and the month are sent.
> No name, no account, nothing that identifies you or your device.
> You can stop at any time in Settings. Games already sent cannot be traced back to you,
> so they cannot be removed one by one.
> [Share my games]  [Not now]

### Backend options (free and simple)

| Option | Cost | Setup | Notes |
|---|---|---|---|
| **Google Apps Script web app + a private Google Sheet** in the project owner's Drive | Free | Paste one script, deploy once | No new account; data stays in the owner's Drive; fine for thousands of games a day. |
| Cloudflare Worker + D1 (SQLite) | Free tier: 100k requests/day, 5 GB | Cloudflare account, `wrangler deploy` | Can replay each game with the rules package and reject bad data; rate limiting built in. |
| Supabase (Postgres, insert-only table with row-level security) | Free tier | Supabase account | Free projects pause after a week without traffic. |

Whatever the backend: insert-only from the app (nobody can read the store through the app's key),
records up to 8 KB, only the tags above accepted, and every game is replayed with the rules
package before it enters the study database.

## 3. Published game records

Searched 2026-12-05. No public database of human Fanorona games was found.

- **Boardspace.net** hosts online Fanorona between people and keeps game archives
  (<https://www.boardspace.net/english/about_fanorona.html>). This is the largest likely source of
  real games. Its archive pages block automated access, so the respectful route is to ask the
  site's operator for an export and permission to use the games in the study.
- **Schadd et al., "Best Play in Fanorona Leads to Draw" (2008)**: the optimal line on the 3×3 board
  (c1-b2A a2-a3W c2-c1W a3-a2 b2-c2W b3-b2A c1-b1 b2-a2W b1-b2 a2-a1 b2-c3W) and the solved status
  of the 9×5 opening moves; no full 9×5 game. Facts and short lines like these can be cited.
- **MindSports, ICGA, Wikipedia**: rules and single capture examples only, no game records.
- Ethnographies and books on Malagasy games (Montgomery 1908, Linton, recent anthropology) describe
  play but were not found to contain move-by-move records.

The best source of real games remains the players themselves: the app's sharing, and games recorded
at clubs, schools and tournaments in Madagascar (typed in, then imported).
