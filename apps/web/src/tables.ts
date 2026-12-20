/**
 * Endgame tables for the engine (WASM), for Fanoron-dimy and Fanoron-tsivy.
 *
 * - Shipped with the app (built by CI into public/tables): dimy up to 7 stones (compact FTB2
 *   bundle, 11 MB gzipped: distances up to 6 stones, win/draw/loss at 7), Sivy up to 4 stones
 *   (0.6 MB). The dimy analysis proves every position with them.
 * - Optional download from Settings, kept in the Cache API on this device: Sivy up to 5
 *   stones (13 MB; proves more Sivy endgames).
 *
 * Works in the page (download, remove) and in the workers (load the best tables there).
 */

const CACHE = 'fanorona-tables-v1';
/** Where the optional tables are published (the web app's site, built by CI). */
const REMOTE = 'https://heritiana-ankatso.github.io/Fanorona/tables/';

export type TableGame = 'dimy' | 'tsivy';

export interface TableSet {
  /** Shipped file, in public/tables. */
  base: string;
  /** Optional download, in public/tables on the website; none when the shipped file is the best. */
  full?: string;
  /** Largest stone count of the download. */
  stones: number;
  /** Approximate download size in MB. */
  mb: number;
}

export const TABLE_SETS: Record<TableGame, TableSet> = {
  dimy: { base: 'dimy-7.ftb.gz', stones: 7, mb: 11 },
  tsivy: { base: 'sivy-4.ftb.gz', full: 'sivy-5.ftb.gz', stones: 5, mb: 13 },
};

/** The game a FEN belongs to, when it has endgame tables: 5 x 5 dimy, 9 x 5 Sivy. */
export function tableGame(fen: string): TableGame | null {
  const ranks = fen.split(' ')[0].split('/');
  const width = ranks[0].replace(/\d/g, (d) => '.'.repeat(Number(d))).length;
  if (ranks.length !== 5) return null;
  return width === 5 ? 'dimy' : width === 9 ? 'tsivy' : null;
}

/** Cache key of a downloaded file (any URL works as a Cache API key). */
const keyOf = (g: TableGame) => `https://fanorona.invalid/tables/${TABLE_SETS[g].full}`;
/** Games with an optional download. */
export const hasDownload = (g: TableGame) => !!TABLE_SETS[g].full;

/** Unpack gzip bytes; some servers already unpacked them (Content-Encoding: gzip). */
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function cached(g: TableGame): Promise<Response | undefined> {
  if (typeof caches === 'undefined' || !hasDownload(g)) return undefined;
  try {
    return await (await caches.open(CACHE)).match(keyOf(g));
  } catch {
    return undefined;
  }
}

/** The optional tables for this game are on this device. */
export async function hasFullTables(g: TableGame): Promise<boolean> {
  return !!(await cached(g));
}

/**
 * Bytes of the best tables available for a game: the downloaded ones, else the ones
 * shipped with the app (`base` is the worker's or page's URL).
 */
export async function bestTableBytes(g: TableGame, base: string): Promise<Uint8Array | null> {
  try {
    const full = await cached(g);
    if (full) return await gunzip(new Uint8Array(await full.arrayBuffer()));
  } catch {
    /* broken cache entry: fall back to the shipped tables */
  }
  try {
    const r = await fetch(new URL(`tables/${TABLE_SETS[g].base}`, base));
    if (!r.ok) return null;
    return await gunzip(new Uint8Array(await r.arrayBuffer()));
  } catch {
    return null;
  }
}

/**
 * Download a game's optional tables and keep them on this device. `onProgress` gets 0-1.
 * Tries next to the app first (the website), then the published copy (Android app).
 */
export async function downloadFullTables(g: TableGame, onProgress: (f: number) => void, signal?: AbortSignal): Promise<void> {
  if (typeof caches === 'undefined') throw new Error('no-cache');
  const set = TABLE_SETS[g];
  if (!set.full) throw new Error('no-download');
  let lastError: unknown = new Error('not-found');
  const full = set.full;
  for (const url of [new URL(`tables/${full}`, location.href).href, REMOTE + full]) {
    try {
      const bytes = await fetchWithProgress(url, set.mb, onProgress, signal);
      // Check it really is a table bundle before keeping it (an app shell may answer with a page).
      const raw = await gunzip(bytes);
      if (raw.length < 7 || !['FTB1', 'FTB2'].includes(String.fromCharCode(...raw.subarray(0, 4))) || raw[4] !== (g === 'dimy' ? 1 : 2) || raw[6] < set.stones) throw new Error('bad-file');
      const cache = await caches.open(CACHE);
      await cache.put(keyOf(g), new Response(bytes as BlobPart, { headers: { 'content-type': 'application/octet-stream' } }));
      onProgress(1);
      return;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
    }
  }
  throw lastError;
}

async function fetchWithProgress(url: string, mb: number, onProgress: (f: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const r = await fetch(url, { signal, cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error(`http-${r.status}`);
  // Content-Length is the packed size; when the server unpacks on the way, guess the size.
  const total = Number(r.headers.get('content-length')) || mb * 1e6;
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(0.99, got / total));
  }
  const bytes = new Uint8Array(got);
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.length;
  }
  return bytes;
}

export async function removeFullTables(g: TableGame): Promise<void> {
  if (typeof caches === 'undefined' || !hasDownload(g)) return;
  await (await caches.open(CACHE)).delete(keyOf(g));
}

/**
 * Downloads that earlier versions offered and this one no longer uses: the 7-stone dimy
 * tables now ship with the app, so a copy downloaded before is only taking space.
 */
const OBSOLETE = ['https://fanorona.invalid/tables/dimy-7.ftb.gz'];

export async function removeObsoleteTables(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CACHE);
    for (const key of OBSOLETE) await cache.delete(key);
  } catch {
    /* nothing to clean, or no Cache API here */
  }
}
