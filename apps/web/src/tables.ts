/**
 * Fanoron-dimy endgame tables for the engine (WASM).
 *
 * - Up to 6 stones (about 5 MB): shipped with the app (public/tables/dimy-6.ftb.gz).
 * - Up to 7 stones (about 30 MB): an optional download from Settings, kept in the
 *   Cache API on this device. With them the engine proves far more positions: the
 *   start of the game in about 2.5 s instead of 9 s.
 *
 * Works in the page (download, remove) and in the workers (load the best tables there).
 */

const CACHE = 'fanorona-tables-v1';
/** Cache key of the downloaded 7-stone tables (any URL works as a Cache API key). */
const FULL_KEY = 'https://fanorona.invalid/tables/dimy-7.ftb';
/** Where the 7-stone tables are published (the web app's site, built by CI). */
const FULL_REMOTE = 'https://heritiana-ankatso.github.io/Fanorona/tables/dimy-7.ftb.gz';
/** Approximate download size, for the Settings text. */
export const FULL_TABLES_MB = 30;

/** Unpack gzip bytes; some servers already unpacked them (Content-Encoding: gzip). */
async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function cached(): Promise<Response | undefined> {
  if (typeof caches === 'undefined') return undefined;
  try {
    return await (await caches.open(CACHE)).match(FULL_KEY);
  } catch {
    return undefined;
  }
}

/** The 7-stone tables are on this device. */
export async function hasFullTables(): Promise<boolean> {
  return !!(await cached());
}

/**
 * Bytes of the best tables available: the downloaded 7-stone tables, else the
 * 6-stone tables shipped with the app (`base` is the worker's or page's URL).
 */
export async function bestTableBytes(base: string): Promise<Uint8Array | null> {
  try {
    const full = await cached();
    if (full) return await gunzip(new Uint8Array(await full.arrayBuffer()));
  } catch {
    /* broken cache entry: fall back to the shipped tables */
  }
  try {
    const r = await fetch(new URL('tables/dimy-6.ftb.gz', base));
    if (!r.ok) return null;
    return await gunzip(new Uint8Array(await r.arrayBuffer()));
  } catch {
    return null;
  }
}

/**
 * Download the 7-stone tables and keep them on this device. `onProgress` gets 0-1.
 * Tries next to the app first (the website), then the published copy (Android app).
 */
export async function downloadFullTables(onProgress: (f: number) => void, signal?: AbortSignal): Promise<void> {
  if (typeof caches === 'undefined') throw new Error('no-cache');
  let lastError: unknown = new Error('not-found');
  for (const url of [new URL('tables/dimy-7.ftb.gz', location.href).href, FULL_REMOTE]) {
    try {
      const bytes = await fetchWithProgress(url, onProgress, signal);
      // Check it really is a table bundle before keeping it (an app shell may answer with a page).
      const raw = await gunzip(bytes);
      if (raw.length < 7 || String.fromCharCode(...raw.subarray(0, 4)) !== 'FTB1' || raw[6] < 7) throw new Error('bad-file');
      const cache = await caches.open(CACHE);
      await cache.put(FULL_KEY, new Response(bytes as BlobPart, { headers: { 'content-type': 'application/octet-stream' } }));
      onProgress(1);
      return;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
    }
  }
  throw lastError;
}

async function fetchWithProgress(url: string, onProgress: (f: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const r = await fetch(url, { signal, cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error(`http-${r.status}`);
  // Content-Length is the packed size; when the server unpacks on the way, guess the size.
  const total = Number(r.headers.get('content-length')) || FULL_TABLES_MB * 1e6;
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

export async function removeFullTables(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await (await caches.open(CACHE)).delete(FULL_KEY);
}
