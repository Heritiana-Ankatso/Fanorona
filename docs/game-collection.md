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

## 2. Anonymous sharing (built, switched off until the receiver is deployed)

Backend chosen by Heritiana (2026-12-05): a **Google Apps Script web app bound to a private
Google Sheet** in the project owner's Drive.

- App side: `apps/web/src/share.ts`. Nothing is offered while `SHARE_URL` is empty.
  Once it is set, the app asks once, after the player's third finished game of their own
  (imported games do not count), and the choice can be changed in Settings
  ("Share games for the study"). "No, thanks" is never asked again.
- Only finished games played in the app are sent, each once, right after it ends; games
  played before the player said yes are not sent. Offline games wait and are sent on the next start.
- Receiver: `backend/share-receiver/Code.gs`. It accepts only the anonymous tags, move tokens,
  at most 8 KB per game and 120 games a minute, drops duplicates, and appends one row per game.
  It cannot be read through the web app, and Apps Script does not see the sender's IP address.

What is sent for each game (`shareBody()`, record from `game.toRecord(anonymousTags(g))`):

```
{"v":1,"app":"0.4.0","options":{ rule options that differ from the defaults },
 "record":"[Variant \"dimy\"]\n[Vela \"no\"]\n[White \"Human\"]\n[Black \"Computer level 3\"]\n[Month \"2026-12\"]\n[Termination \"resignation\"]\n[Result \"0-1\"]\n\n1. b2 9A a3 3A ... 0-1"}
```

Not sent: names, the exact date or time, comments, any account or device id.

### Consent text (in the app, English, French and Malagasy)

> **Help the Fanorona study?**
> Share your finished games, anonymously, to help us learn how people play and to make
> the computer player and the lessons better.
> Only the moves, the kind of game, the result, the computer level and the month are sent.
> No name, no account, nothing that identifies you or your device.
> You can stop at any time in Settings. Games already sent cannot be traced back to you,
> so they cannot be removed one by one.
> [No, thanks]  [Share my games]

### Setting up the receiver (once)

1. Open <https://script.new> (signed in to the project's Google account). Replace the code with
   `backend/share-receiver/Code.gs` and save.
2. Choose the function `setup` and click **Run**; allow the access it asks for. It creates the private
   Sheet *Fanorona study: shared games* in your Drive and prints its link.
3. **Deploy → New deployment → Web app**; Execute as *Me*; Who has access *Anyone*. Deploy.
4. Copy the web app URL (`https://script.google.com/macros/s/.../exec`) into `SHARE_URL` in
   `apps/web/src/share.ts`, and release the app.

To pause collection, archive the deployment (Deploy → Manage deployments); the app keeps games queued.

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
