// Offline support. Pages (HTML) come from the network first, so a reload shows the newest version,
// and from the cache when offline or slow. Other files (named by content hash) come from the cache
// first and are refreshed in the background. version.json is never cached: it tells an open page
// that a newer version is out. Only caches named fanorona-v* belong to this worker: the app keeps
// its downloaded endgame tables in 'fanorona-tables-v1'.
const CACHE = 'fanorona-v11';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('fanorona-v') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function networkFirst(req, cache) {
  return new Promise((resolve) => {
    let done = false;
    const fallback = () =>
      cache.match(req, { ignoreSearch: true }).then((c) => {
        if (!done && c) {
          done = true;
          resolve(c);
        }
        return c;
      });
    // Slow network: show the cached page after 4 s, but keep the download going for next time.
    const timer = setTimeout(fallback, 4000);
    fetch(req)
      .then((res) => {
        clearTimeout(timer);
        if (res.ok) cache.put(req, res.clone());
        if (!done) {
          done = true;
          resolve(res);
        }
      })
      .catch(() => {
        clearTimeout(timer);
        fallback().then((c) => {
          if (!done) {
            done = true;
            resolve(c || Response.error());
          }
        });
      });
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json')) return; // straight to the network
  // The optional tables (30 and 13 MB) are kept by the app itself (src/tables.ts), not here.
  if (url.pathname.endsWith('/dimy-7.ftb.gz') || url.pathname.endsWith('/sivy-5.ftb.gz')) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) return networkFirst(req, cache);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
