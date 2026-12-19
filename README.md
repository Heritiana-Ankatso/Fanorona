# Fanorona

Apps, an engine and study tools for **Fanorona**, the Malagasy strategy game, in its three forms:
**Fanoron-telo** (3 × 3), **Fanoron-dimy** (5 × 5) and **Fanoron-tsivy** (9 × 5).

## Get the app

- **Android:** download `Fanorona-<version>.apk` from the [latest release](https://github.com/Heritiana-Ankatso/Fanorona/releases/latest)
  and open it on your phone. Android asks once to allow installing apps from your browser or file manager.
  New releases install over the old one.
- **Web:** <https://heritiana-ankatso.github.io/Fanorona/> (published from `main` by GitHub Pages).
  On a phone you can also choose *Add to Home screen* to install it; it works offline once loaded.

In the app, choose **New game** to pick the game, play against the computer (levels 1–10) or with
two players on one device, and change rule options.

**Two phones.** In the Android app, choose **New game → Two devices**. Your phone hosts the game and
shows a QR code. The other phone scans it with its camera and plays in the Fanorona app if it is
installed (Android), or in its browser otherwise (any phone). Both phones must be on the same Wi-Fi,
or the other phone on the host phone's hotspot; no internet is needed. The QR button at the top
shows the code again. Moves can't be taken back in a two-device game. Keep the app open on the host
phone: Android may stop it in the background, which ends the game for the other phone.

## How to play

New to Fanorona? The **learning guide** takes you from the first rules to strategy for all three games: in the app under **Learn** ([learn.html](https://heritiana-ankatso.github.io/Fanorona/learn.html)), with boards to step through and puzzles to play, or as a page to read: [docs/learn.md](docs/learn.md).

**The board.** Stones sit on the points and move along the lines to a neighbouring empty point.
Every point has lines up, down, left and right; every other point (the corners, the centre and so on)
also has diagonal lines. White moves first.

**Fanoron-tsivy and Fanoron-dimy** (22 or 12 stones each, the board full except the centre point).

1. **Capture by approach:** move a stone towards an enemy stone so that it lands right next to it
   along the line of movement. That stone is captured, and so is every enemy stone directly behind it
   on the same line, up to the first gap or own stone.
2. **Capture by withdrawal:** move a stone directly away from an adjacent enemy stone. That stone and
   the unbroken line of enemy stones behind it are captured.
3. If one step can capture both ways, you choose one. The app highlights both lines.
4. **Capturing is compulsory.** If any capture is possible you must capture; otherwise you make an
   ordinary step (*paika*).
5. **Chains.** After a capture the same stone may keep capturing, but never moving twice in a row in
   the same direction and never returning to a point it already visited in this move. You may stop
   whenever you like (press **End move**, or tap the stone again).
6. **Winning:** capture all enemy stones. A player who cannot move loses (options make it a draw, or a loss for the player who made the last move).
   The game is drawn by agreement, when the same position occurs three times, or after 50 moves each
   without a capture.

**Vela.** After a decisive game the loser may ask for the *vela* game: the loser plays White and moves
first, and the previous winner may not capture until down to 7 stones in Fanoron-tsivy (5 in Fanoron-dimy), and must
always leave the opponent a capture, or loses. The app offers it at the end of a won game.

**Fanoron-telo** (3 stones each, empty board). Players take turns placing their three stones, then take
turns moving one stone along a line to an empty neighbouring point. Three in a row on any of the eight
lines wins, but only once all three stones have moved since they were placed: a row made while placing
does not count. The app marks stones that have not moved yet with a dashed ring. A player who cannot move loses
(options make it a draw, or a win for the blocked player; the game is a draw with perfect play under all three).
A telo game is drawn when a position occurs three times (an option makes it five, or never) or after 30 moves each.

**Notation.** The app lists moves as point paths: `f2-e3A` is a stone moving from f2 to e3 capturing by
approach (`W` for withdrawal), `b2-c2A-c3A` a two-step chain, `@b2` a telo placement. Game records
(*Copy game*) store the same moves in direction notation (`f2 7A`), as the engine reads them.

## The project

| Folder | What it is |
| --- | --- |
| `packages/rules` | TypeScript rules core: boards, move generation with capture chains, rule options, notation, positions (FEN), game records, perft. No dependencies. |
| `apps/web` | The app for browsers and phones (PWA). Runs the engine's WASM build in a Web Worker. |
| `apps/web/android` | Capacitor wrapper that turns the web app into the Android APK. |
| `engine` | Rust engine with strength levels 1–10, a text protocol (FEP) and a WASM build. See `engine/README.md`. |

Rule choices that players vary, or that are still to be confirmed (vela stone counts, the telo opening),
are options in `packages/rules/src/options.ts` and in the engine, with the agreed rules as defaults.
The TypeScript core and the engine are cross-checked by perft counts.

## Developing

```sh
npm install
npm test             # rules core and computer player tests
npm run dev          # the app at http://localhost:5173
npm run build        # static site in apps/web/dist
```

Android, with Android Studio or the Android SDK and JDK 21 installed:

```sh
npm run build
cd apps/web && npx cap sync android
cd android && ./gradlew assembleRelease   # app/build/outputs/apk/release/app-release.apk
```

## Releases

GitHub Actions (`.github/workflows`) test every pull request, deploy the web app to GitHub Pages on
every push to `main`, and build an APK for every pull request and push. To release a version, publish
a GitHub release with a tag like `v0.2.0` (on GitHub: *Releases → Draft a new release*); the Android
workflow then builds the APK with that version and attaches it to the release. The tag must match the
version in `apps/web/package.json`, or the build fails. Once partial in-app updates are in, the release
also gets `web-manifest.json` and the web app's files (`web-<sha256>`), so phones can download only
the files that changed.

**Updates in the app.** The Android app checks GitHub releases (at most once a day, and from
Settings) and updates itself after the person agrees. When a release changes only the web app (HTML,
JavaScript, the engine's WASM, the endgame tables), the phone downloads just the files that changed,
keeps the others, deletes the ones the release no longer has, and restarts into the new version; if
that version does not start, the next launch goes back to the previous one. A full APK download (and
Android's installer) is needed only when native code changed: the Android project, its Capacitor
packages or `capacitor.config.json`. Each build writes `dist/web-manifest.json` (every file's SHA-256,
and a fingerprint of the native side), and a release carries that manifest and one `web-<sha256>`
asset per file, made by `node apps/web/scripts/web-bundle.mjs stage apps/web/dist release-web` in the
job that builds the APK. The release tag must match the version in `apps/web/package.json`.

**Signing.** Release APKs are signed with a private key that is not in the repository. GitHub Actions
reads it from four repository secrets: `ANDROID_KEYSTORE_BASE64` (the keystore file, base64-encoded),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Keep a backup of the
keystore and its password: without it, new versions cannot be installed as updates. Pull-request and
local builds without the secrets are signed with a debug key and are only for testing. Every build signed with the
release key is checked against the release certificate (SHA-256 `5afd37df…aaa9fb30`); a release build
that is not signed with it fails instead of publishing an APK that can't update the installed app.
