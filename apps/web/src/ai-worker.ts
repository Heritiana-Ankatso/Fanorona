/// <reference lib="webworker" />
/**
 * Computer player worker. Uses the Rust engine's WASM build (engine/wasm) through its
 * FEP text protocol; falls back to the small TypeScript search in ai.ts if the engine
 * cannot load or answers with a move the rules core does not accept.
 */
import { parseFen, parseLegal, type RuleOptions } from '@fanorona/rules';
import { chooseMove, type SearchResult } from './ai';
import { FanoronaEngine } from '../../../engine/wasm/fanorona-engine.js';
import wasmUrl from '../../../engine/wasm/fanorona_engine.wasm?url';

export interface AiRequest {
  id: number;
  /** Start of the game, plus the moves played, so the engine knows the history (repetition). */
  startFen: string;
  moves: string[];
  /** Current position. */
  fen: string;
  options: RuleOptions;
  /** 1-10 */
  level: number;
  avoidKeys: string[];
}

let engine: Promise<FanoronaEngine | null> | null = null;
let tables: Promise<number> | null = null;

function loadEngine(): Promise<FanoronaEngine | null> {
  engine ??= FanoronaEngine.load(new URL(wasmUrl, self.location.href))
    .then((e) => (e.command('fep').includes('fepok') ? e : null))
    .catch(() => null);
  return engine;
}

/**
 * Fanoron-dimy endgame tables up to 6 stones (about 5 MB, built by CI into public/tables).
 * With them the engine plays dimy perfectly in practice from levels 7 up: it proves which
 * moves win, draw or lose and never plays a proven losing move. Without them it builds
 * 5-stone tables itself, which proves fewer positions in time.
 */
function loadTables(e: FanoronaEngine): Promise<number> {
  tables ??= fetch(new URL('tables/dimy-6.ftb.gz', self.location.href))
    .then(async (r) => {
      if (!r.ok) return 0;
      let bytes = new Uint8Array(await r.arrayBuffer());
      // Some servers unpack .gz files on the way (Content-Encoding: gzip), others don't.
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      }
      return e.loadTables(bytes);
    })
    .catch(() => 0);
  return tables;
}

function engineMove(e: FanoronaEngine, req: AiRequest): string | null {
  for (const [name, value] of Object.entries(req.options)) {
    e.command(`setoption name ${name} value ${value}`);
  }
  const moves = req.moves.length ? ` moves ${req.moves.join(' ')}` : '';
  const err = e.command(`position fen ${req.startFen}${moves}`);
  if (err.includes('error')) return null;
  return FanoronaEngine.bestmove(e.command(`go level ${req.level}`));
}

/** 5 x 5 board (Fanoron-dimy): five ranks of five points. */
function isDimy(fen: string): boolean {
  const ranks = fen.split(' ')[0].split('/');
  const width = ranks[0].replace(/\d/g, (d) => '.'.repeat(Number(d))).length;
  return ranks.length === 5 && width === 5;
}

self.onmessage = async (ev: MessageEvent<AiRequest>) => {
  const req = ev.data;
  let result: SearchResult | null = null;
  let source = 'engine';
  const e = await loadEngine();
  // Strong dimy play: wait for the tables (fetched once, then cached by the service worker).
  if (e && req.level >= 7 && isDimy(req.fen)) await loadTables(e);
  if (e) {
    try {
      const move = engineMove(e, req);
      if (move && parseLegal(parseFen(req.fen), req.options, move)) result = { move, score: 0, depth: 0, nodes: 0 };
    } catch {
      result = null;
    }
  }
  // Fallback: the TypeScript search has levels 1-5.
  if (!result) source = 'fallback';
  result ??= chooseMove(req.fen, req.options, Math.ceil(req.level / 2), req.avoidKeys);
  (self as unknown as Worker).postMessage({ id: req.id, result, source });
};
