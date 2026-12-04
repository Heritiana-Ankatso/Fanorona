# Fanorona

Apps, engines and study tools for Fanorona, the Malagasy strategy game, in its three forms:
**Fanoron-telo** (3 × 3), **Fanoron-dimy** (5 × 5) and **Fanoron-tsivy** (9 × 5).

## Layout

| Folder | What it is |
| --- | --- |
| `packages/rules` | TypeScript rules core: boards, move generation with capture chains, rule options, notation, positions (FEN), game records, perft. No dependencies. |
| `apps/web` | The playable app for browsers and phones (installable as a PWA): two players on one device, or against the computer at five levels. |
| `engine/` | Rust engine with adjustable strength (built in a separate branch; the app will load its WASM build). |

## Rules

The rules follow the project's rules specification. Choices that are still open or that players vary
(no-move result, draw rules, vela stone counts, first-move restriction) are `RuleOptions` in
`packages/rules/src/options.ts`, with the agreed rules as defaults, and can be changed in the app's
New game dialog.

Moves are shown to players in point path notation (`f2-e3A`) and stored in direction notation (`f2 7A`).

## Developing

```sh
npm install
npm test          # rules and computer player tests
npm run dev       # app at http://localhost:5173
npm run build     # static site in apps/web/dist
```

The built site in `apps/web/dist` is static and works from any sub-path, so it can be served from
GitHub Pages or wrapped for Android.
