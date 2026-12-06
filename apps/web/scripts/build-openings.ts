/**
 * Builds the opening explorer data (apps/web/public/openings.json) from the strongest
 * self-play games in study/games (engine at depth 4, one random first move).
 *
 *   npx vite-node apps/web/scripts/build-openings.ts
 *
 * OPENINGS_SIVY=<file.tsv.gz> (or OPENINGS_DIMY) replaces a variant's games file, e.g. with
 * a larger private game set that is not in the repository: only the tallies end up in
 * openings.json, never the games.
 *
 * For each position reached in the first MAX_PLY plies from the usual start, the moves
 * played there, with how many games each led to and how those games ended.
 * Positions are keyed by positionKey, so transpositions meet.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { Game, parseLegal, positionKey, type Variant } from '@fanorona/rules';

const MAX_PLY = 14;
const MIN_GAMES = 8;
const root = resolve(__dirname, '../../..');
const SOURCES: [Variant, string][] = [
  ['dimy', process.env.OPENINGS_DIMY ?? 'study/games/dimy-depth4-20000.tsv.gz'],
  ['tsivy', process.env.OPENINGS_SIVY ?? 'study/games/sivy-depth4-18721.tsv.gz'],
];

type Tally = [number, number, number]; // white wins, draws, black wins
const out: Record<string, { games: number; source: string; positions: Record<string, [string, number, number, number][]> }> = {};

for (const [variant, file] of SOURCES) {
  const lines = gunzipSync(readFileSync(resolve(root, file))).toString('utf8').trim().split('\n');
  const tree = new Map<string, Map<string, Tally>>();
  let used = 0;
  for (const line of lines) {
    const [, result, , , moves] = line.split('\t');
    const r = result === '1-0' ? 0 : result === '0-1' ? 2 : 1;
    const game = new Game({ variant });
    const list = moves.split(' ');
    let ok = true;
    for (let ply = 0; ply < Math.min(MAX_PLY, list.length); ply++) {
      const m = parseLegal(game.position, game.options, list[ply]);
      if (!m) { ok = false; break; }
      const key = positionKey(game.position);
      let node = tree.get(key);
      if (!node) tree.set(key, (node = new Map()));
      const pm = game.play(m);
      let t = node.get(pm.pointPath);
      if (!t) node.set(pm.pointPath, (t = [0, 0, 0]));
      t[r]++;
    }
    if (ok) used++;
  }
  const positions: Record<string, [string, number, number, number][]> = {};
  for (const [key, node] of tree) {
    const rows = [...node]
      .filter(([, t]) => t[0] + t[1] + t[2] >= MIN_GAMES)
      .map(([mv, t]) => [mv, ...t] as [string, number, number, number])
      .sort((a, b) => b[1] + b[2] + b[3] - (a[1] + a[2] + a[3]));
    if (rows.length) positions[key] = rows;
  }
  out[variant] = { games: used, source: 'engine self-play, depth 4', positions };
  console.log(variant, used, 'games,', Object.keys(positions).length, 'positions');
}
writeFileSync(resolve(root, 'apps/web/public/openings.json'), JSON.stringify(out));
