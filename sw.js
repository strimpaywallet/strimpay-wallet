
/* ==========================================
   StrimPay Wallet — Service Worker v5
   Network Reliability & PWA Optimization
   Updated App Logo & Cache Refresh
========================================== */

const CACHE_PREFIX = 'strimpay-';
const CACHE_NAME = 'strimpay-v5';
const NETWORK_TIMEOUT = 6000;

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

/* INSTALL */

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    await cache.addAll(
      PRECACHE_URLS.map(path =>
        new Request(new URL(path, BASE), {
          cache: 'reload'
        })
      )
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
        .filter(key =>
          key.startsWith(CACHE_PREFIX) &&
          key !== CACHE_NAME
        )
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

async function fetchWithTimeout(request) {
  const controller = new AbortController();

  const timer = setTimeout(() => {
    controller.abort();
  }, NETWORK_TIMEOUT);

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

  if (
    response.ok &&
    response.type === 'basic' &&
    !response.redirected
  ) {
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

  // Never intercept non-GET requests
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache external API requests
  if (url.origin !== self.location.origin) return;

  url.search = '';
  url.hash = '';

  const key = url.href;

  // Only cache approved application files
  if (!ALLOWED_URLS.has(key)) return;

  /* PAGE NAVIGATION */

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);

      try {
        const response = await updateCache(
          request,
          key,
          cache
        );

        if (response.ok) return response;

        return (await cache.match(key)) || response;

      } catch (error) {
        const cached = await cache.match(key);

        if (cached) return cached;

        return new Response(
          `<!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="UTF-8">
            <meta name="viewport"
              content="width=device-width, initial-scale=1">
            <title>StrimPay — Offline</title>
            <style>
              * {
                box-sizing: border-box;
              }
              body {
                margin: 0;
                min-height: 100vh;
                display: flex;
                align-items: center;
                justify-content: center;
                background: #05080c;
                color: #f1f5f9;
                font-family: Arial, sans-serif;
                text-align: center;
                padding: 24px;
              }
              main {
                max-width: 360px;
                width: 100%;
              }
              h1 {
                color: #38bdf8;
                font-size: 32px;
              }
              h2 {
                font-size: 20px;
              }
              p {
                color: #8899a6;
                line-height: 1.6;
              }
              button {
                width: 100%;
                padding: 15px;
                margin-top: 16px;
                border: 0;
                border-radius: 12px;
                background: #0284c7;
                color: white;
                font-size: 16px;
                font-weight: bold;
                cursor: pointer;
              }
            </style>
          </head>
          <body>
            <main>
              <h1>StrimPay</h1>
              <h2>Connection unavailable</h2>
              <p>
                Please check your internet connection
                and try again.
              </p>
              <button onclick="location.reload()">
                Try Again
              </button>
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
      }
    })());

    return;
  }

  /* STATIC FILES — CACHE & BACKGROUND UPDATE */

  const cachePromise = caches.open(CACHE_NAME);

  const refresh = cachePromise
    .then(cache => updateCache(request, key, cache))
    .catch(() => null);

  event.waitUntil(refresh);

  event.respondWith((async () => {
    const cache = await cachePromise;
    const cached = await cache.match(key);

    if (cached) return cached;

    return (await refresh) || Response.error();
  })());
});

/* END — STRIMPAY SERVICE WORKER V5 */
