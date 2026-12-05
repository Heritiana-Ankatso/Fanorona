/**
 * Opening explorer: for a position near the start, the moves played there in the strongest
 * engine self-play games (study/games, depth 4) and how those games ended.
 * Data: public/openings.json, built by scripts/build-openings.ts. Loaded on first use.
 */
import { parseLegal, positionKey, type Move, type Position, type RuleOptions, type Variant } from '@fanorona/rules';

interface OpeningsFile {
  [variant: string]: { games: number; source: string; positions: Record<string, [string, number, number, number][]> };
}

export interface ExplorerRow {
  move: Move;
  /** Point path, as the games file writes it. */
  text: string;
  games: number;
  white: number;
  draws: number;
  black: number;
}

let data: OpeningsFile | null = null;
let loading: Promise<OpeningsFile | null> | null = null;

export function explorerLoaded(): boolean {
  return data !== null;
}

/** Loads the explorer data once; resolves to null when it cannot be fetched (offline on first use). */
export function loadExplorer(): Promise<OpeningsFile | null> {
  if (data) return Promise.resolve(data);
  loading ??= fetch(new URL('openings.json', document.baseURI).href)
    .then((r) => (r.ok ? (r.json() as Promise<OpeningsFile>) : null))
    .then((d) => (data = d))
    .catch(() => {
      loading = null;
      return null;
    });
  return loading;
}

/** Number of games behind the explorer for a game, or 0 when there is none. */
export function explorerGames(variant: Variant): number {
  return data?.[variant]?.games ?? 0;
}

/** Moves from this position, most played first; only moves legal under the current rules. */
export function explorerRows(pos: Position, opts: RuleOptions): ExplorerRow[] {
  const rows = data?.[pos.variant]?.positions[positionKey(pos)];
  if (!rows) return [];
  const out: ExplorerRow[] = [];
  for (const [text, white, draws, black] of rows) {
    const move = parseLegal(pos, opts, text);
    if (move) out.push({ move, text, games: white + draws + black, white, draws, black });
  }
  return out;
}
