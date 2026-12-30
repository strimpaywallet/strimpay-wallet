/* ==========================================
   StrimPay Wallet — Service Worker v6
   Network Reliability & PWA Optimization
========================================== */

const CACHE_PREFIX = 'strimpay-';
const CACHE_NAME = 'strimpay-v6';
const NETWORK_TIMEOUT = 4500;

const BASE = self.registration.scope;

const PRECACHE_URLS = [
  './',
  './index.html',
  './app.html',
  './style.css',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

const ALLOWED_URLS = new Set(
  PRECACHE_URLS.map(path => new URL(path, BASE).href)
);

/* INSTALL (resilient per-file precache) */

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await Promise.allSettled(
      PRECACHE_URLS.map(async path => {
        const url = new URL(path, BASE).href;
        try {
          const req = new Request(url, { cache: 'reload' });
          const res = await fetch(req);
          if (res.ok && res.type === 'basic') {
            await cache.put(url, res);
          }
        } catch (_) {
          // Do not block SW install if one asset is slow/unavailable
        }
      })
    );

    await self.skipWaiting();
  })());
});

/* ACTIVATE */

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map(key => caches.delete(key))
    );

    await self.clients.claim();
  })());
});

/* MESSAGE HANDLER */

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* NETWORK TIMEOUT */

async function fetchWithTimeout(request, timeoutMs = NETWORK_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(request, {
      signal: controller.signal,
      cache: 'no-cache'
    });
  } finally {
    clearTimeout(timer);
  }
}

/* SAFE CACHE UPDATE */

async function updateCache(request, key, cache) {
  const response = await fetchWithTimeout(request);

  if (response.ok && response.type === 'basic') {
    try {
      await cache.put(key, response.clone());
    } catch (error) {
      console.warn('[StrimPay SW] Cache update failed:', error);
    }
  }

  return response;
}

/* FETCH HANDLER */

self.addEventListener('fetch', event => {
  const request = event.request;

  // Never intercept non-GET requests (mutations, auth, RPCs)
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept or cache external APIs / CDNs / tokens
  if (url.origin !== self.location.origin) return;

  url.search = '';
  url.hash = '';
  const key = url.href;

  if (!ALLOWED_URLS.has(key)) return;

  /* PAGE NAVIGATION — Cache-First Shell + Background Refresh */
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(key) || await cache.match(new URL('./app.html', BASE).href);

      const refreshPromise = updateCache(request, key, cache).catch(() => null);

      if (cached) {
        event.waitUntil(refreshPromise);
        return cached;
      }

      const networkResponse = await refreshPromise;
      if (networkResponse && networkResponse.ok) return networkResponse;

      return new Response(
        `<!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>StrimPay — Offline</title>
          <style>
            * { box-sizing: border-box; }
            body {
              margin: 0; min-height: 100vh; display: flex; align-items: center;
              justify-content: center; background: #05080c; color: #f1f5f9;
              font-family: system-ui, -apple-system, Arial, sans-serif;
              text-align: center; padding: 24px;
            }
            main { max-width: 360px; width: 100%; }
            h1 { color: #38bdf8; font-size: 32px; margin: 0 0 8px; }
            h2 { font-size: 20px; margin: 0 0 10px; }
            p { color: #8899a6; line-height: 1.6; margin: 0 0 16px; }
            button {
              width: 100%; padding: 15px; border: 0; border-radius: 12px;
              background: #0284c7; color: #fff; font-size: 16px; font-weight: 700; cursor: pointer;
            }
          </style>
        </head>
        <body>
          <main>
            <h1>StrimPay</h1>
            <h2>Connection unavailable</h2>
            <p>Check your internet connection and try again.</p>
            <button onclick="location.reload()">Try Again</button>
          </main>
        </body>
        </html>`,
        {
          status: 503,
          headers: {
            'Content-Type': 'text/html; charset=UTF-8',
            'Cache-Control': 'no-store'
          }
        }
      );
    })());
    return;
  }

  /* STATIC FILES — Cache-First, Populate on Miss */
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(key);
    if (cached) return cached;

    try {
      return await updateCache(request, key, cache);
    } catch (_) {
      return Response.error();
    }
  })());
});
