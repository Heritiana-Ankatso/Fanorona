// Fanorona engine in the browser (or a Web Worker, or Node 18+).
//
//   import { FanoronaEngine } from './fanorona-engine.js';
//   const engine = await FanoronaEngine.load(new URL('./fanorona_engine.wasm', import.meta.url));
//   engine.command('position startpos sivy moves f2 7A');
//   const reply = engine.command('go level 5');   // "...\nbestmove d4 3W\n"
//   const best = FanoronaEngine.bestmove(reply);  // "d4 3W"
//
// Searching blocks the calling thread for up to the level's time budget
// (0.2 s at level 1, 5 s at level 10), so call it from a Web Worker in apps.

export class FanoronaEngine {
  constructor(instance) {
    this.exports = instance.exports;
    this.encoder = new TextEncoder();
    this.decoder = new TextDecoder();
  }

  /** Load from a URL, a Response, or raw bytes (ArrayBuffer / Uint8Array). */
  static async load(source) {
    const imports = { env: { now_ms: () => performance.now() } };
    let result;
    if (source instanceof ArrayBuffer || ArrayBuffer.isView(source)) {
      result = await WebAssembly.instantiate(source, imports);
    } else {
      const response = source instanceof Response ? source : await fetch(source);
      result = await WebAssembly.instantiate(await response.arrayBuffer(), imports);
    }
    return new FanoronaEngine(result.instance);
  }

  /** Send one or more FEP command lines; returns the engine's response text. */
  command(text) {
    const bytes = this.encoder.encode(text);
    const ptr = this.exports.fep_alloc(bytes.length);
    new Uint8Array(this.exports.memory.buffer, ptr, bytes.length).set(bytes);
    const out = this.exports.fep_command(ptr, bytes.length);
    const len = this.exports.fep_output_len();
    return this.decoder.decode(new Uint8Array(this.exports.memory.buffer, out, len));
  }

  /**
   * Load endgame tables (a bundle from `fanorona-engine study tb-bundle`, as bytes).
   * Returns the largest number of stones covered, or 0 if the bytes are not a bundle.
   */
  loadTables(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const ptr = this.exports.fep_alloc(data.length);
    new Uint8Array(this.exports.memory.buffer, ptr, data.length).set(data);
    return this.exports.tb_load(ptr, data.length);
  }

  /** The move from a "bestmove ..." line, or null for "bestmove none". */
  static bestmove(reply) {
    const line = reply.split('\n').find((l) => l.startsWith('bestmove '));
    if (!line) return null;
    const move = line.slice('bestmove '.length).trim();
    return move === 'none' ? null : move;
  }

  /** Convenience: best move for a FEN at a strength level 1-10. */
  chooseMove(fen, level = 5) {
    this.command(`position fen ${fen}`);
    return FanoronaEngine.bestmove(this.command(`go level ${level}`));
  }
}
