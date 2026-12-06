/// <reference lib="webworker" />
/**
 * Game analysis worker: runs the Rust engine (WASM) over every position of a game.
 * Kept apart from the computer player's worker so analysis never delays a move.
 */
import { FanoronaEngine } from '../../../engine/wasm/fanorona-engine.js';
import wasmUrl from '../../../engine/wasm/fanorona_engine.wasm?url';
import { analyse, type AnalysisRequest, type PositionEval } from './analysis';
import { bestTableBytes, type TableGame } from './tables';

export interface AnalysisJob extends AnalysisRequest {
  /** Fanoron-telo (three in a row): the engine answers from its solved table. */
  telo: boolean;
  /** Load this game's endgame tables first, for the proof search. */
  tables?: TableGame;
}

export type AnalysisMessage =
  | { type: 'position'; eval: PositionEval }
  | { type: 'done' }
  | { type: 'error'; message: string };

const post = (m: AnalysisMessage) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (ev: MessageEvent<AnalysisJob>) => {
  const job = ev.data;
  try {
    const engine = await FanoronaEngine.load(new URL(wasmUrl, self.location.href));
    if (!engine.command('fep').includes('fepok')) throw new Error('The engine did not start.');
    if (job.tables) {
      const bytes = await bestTableBytes(job.tables, self.location.href);
      if (bytes) engine.loadTables(bytes);
    }
    analyse((line) => engine.command(line), job, (e) => post({ type: 'position', eval: e }), job.telo);
    post({ type: 'done' });
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
