/**
 * The app's single entry point to a computer player. Today it runs the placeholder
 * search in ai.ts inside a Web Worker; when the Rust engine's WASM build is ready,
 * this is the only file that changes ("position fen ..." / "go level N" -> "bestmove ...").
 */
import type { RuleOptions } from '@fanorona/rules';
import { chooseMove, type SearchResult } from './ai';
import type { AiRequest } from './ai-worker';
import type { AnalysisJob, AnalysisMessage } from './analysis-worker';
import type { PositionEval } from './analysis';

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, (r: SearchResult | null) => void>();

/** New endgame tables were downloaded or removed: start a fresh worker for the next move. */
let staleWorker = false;
export function tablesChanged(): void {
  staleWorker = true;
}

function getWorker(): Worker {
  if (worker && staleWorker && pending.size <= 1) { // only the request being sent
    worker.terminate();
    worker = null;
  }
  staleWorker = false;
  if (!worker) {
    worker = new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; result: SearchResult | null; source?: string }>) => {
      console.debug(`computer move ${e.data.result?.move} from ${e.data.source}`);
      pending.get(e.data.id)?.(e.data.result);
      pending.delete(e.data.id);
    };
  }
  return worker;
}

let workersBroken = false;

export function requestMove(
  startFen: string,
  moves: string[],
  fen: string,
  options: RuleOptions,
  level: number,
  avoidKeys: string[],
): Promise<SearchResult | null> {
  const id = nextId++;
  const req: AiRequest = { id, startFen, moves, fen, options, level, avoidKeys };
  const onMainThread = () =>
    new Promise<SearchResult | null>((resolve) => setTimeout(() => resolve(chooseMove(fen, options, Math.ceil(level / 2), avoidKeys)), 30));
  if (workersBroken) return onMainThread();
  return new Promise((resolve) => {
    pending.set(id, resolve);
    try {
      const w = getWorker();
      // Some hosts block module workers: fall back to searching on the page itself.
      w.onerror = () => {
        workersBroken = true;
        worker = null;
        pending.delete(id);
        onMainThread().then(resolve);
      };
      w.postMessage(req);
    } catch {
      workersBroken = true;
      pending.delete(id);
      onMainThread().then(resolve);
    }
  });
}

/** Abandon any search in progress (new game, undo). */
export function cancelSearch(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const resolve of pending.values()) resolve(null);
  pending.clear();
}

// ---------------------------------------------------------------- game analysis


/**
 * Analyse a game in its own worker. Calls `onPosition` as each position is scored,
 * then `onEnd` (with an error message if it failed). Returns a function that stops it.
 */
export function startAnalysis(
  job: AnalysisJob,
  onPosition: (e: PositionEval) => void,
  onEnd: (error?: string) => void,
): () => void {
  let w: Worker;
  try {
    w = new Worker(new URL('./analysis-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    onEnd('This browser cannot run the analysis.');
    return () => {};
  }
  let ended = false;
  const end = (err?: string) => {
    if (ended) return;
    ended = true;
    w.terminate();
    onEnd(err);
  };
  w.onmessage = (e: MessageEvent<AnalysisMessage>) => {
    const m = e.data;
    if (m.type === 'position') onPosition(m.eval);
    else end(m.type === 'error' ? m.message : undefined);
  };
  w.onerror = () => end('The analysis engine could not start.');
  w.postMessage(job);
  return () => {
    ended = true;
    w.terminate();
  };
}
