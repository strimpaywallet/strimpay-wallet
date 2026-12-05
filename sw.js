/* StrimPay Wallet — Service Worker
 * Bump CACHE_NAME on every deploy that changes app.html / style.css / manifest.json.
 */
const CACHE_NAME = 'strimpay-v2';

/* Files precached on install. Each is added independently so one missing
 * file cannot abort the whole install (the old cache.addAll did exactly that). */
const PRECACHE_URLS = [
  './',
  './index.html',
  './app.html',
  './style.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(
      PRECACHE_URLS.map(url =>
        cache.add(url).catch(err => console.warn('[SW] precache skipped:', url, err))
      )
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;

  /* Only handle GET; only handle same-origin.
   * Cross-origin (CoinGecko prices) goes straight to network, uncached. */
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* Navigations: network-first so HTML updates actually reach users,
   * with an offline fallback matched ignoring ?query strings. */
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, fresh.clone()).catch(() => {});
        return fresh;
      } catch {
        return (await caches.match(req, { ignoreSearch: true }))
          || (await caches.match('./app.html'))
          || (await caches.match('./index.html'))
          || Response.error();
      }
    })());
    return;
  }

  /* Static assets: cache-first, then network, then store for next time. */
  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.status === 200 && fresh.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch {
      return Response.error();
    }
  })());
});