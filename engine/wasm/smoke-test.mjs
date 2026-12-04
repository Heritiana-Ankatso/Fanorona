// node wasm/smoke-test.mjs : checks the WASM build answers like the native binary.
import { readFile } from 'node:fs/promises';
import { FanoronaEngine } from './fanorona-engine.js';

const bytes = await readFile(new URL('./fanorona_engine.wasm', import.meta.url));
const engine = await FanoronaEngine.load(bytes);
const assert = (cond, msg) => { if (!cond) { console.error('FAIL', msg); process.exit(1); } };

assert(engine.command('fep').includes('fepok'), 'handshake');
engine.command('position startpos tsivy');
assert(engine.command('perft 3').startsWith('perft 3 724'), 'perft');
const legal = engine.command('legal');
assert(legal.startsWith('legal 5') && legal.includes('path f2-e3A'), 'legal list');
const best = engine.chooseMove('BBBBB/BBBBB/BW1BW/WWWWW/WWWWW w 0 1 -', 3);
assert(best && /^[a-e][1-5] /.test(best), 'chooseMove ' + best);
engine.command('position startpos telo');
const telo = engine.command('go level 10');
assert(/bestmove @[a-c][1-3]/.test(telo) && telo.includes('score cp 0'), 'telo is a draw: ' + telo);
console.log('wasm ok; dimy level 3 plays', best);
