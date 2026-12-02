// Placeholders replaced by scripts/pwa-post-build.js during build:pwa
const CACHE = '__FOLIO_CACHE_NAME__';
const APP_SHELL = __FOLIO_APP_SHELL__;
const BUILD_ID = '__FOLIO_BUILD_ID__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => {
      // Precache the app shell and static assets emitted by the build.
      // AddAll fails atomically, so catch per-asset errors and log them
      // rather than failing the whole install.
      return Promise.all(
        APP_SHELL.map((url) =>
          cache.add(url).catch((err) => {
            console.error(`[SW ${BUILD_ID}] failed to cache ${url}:`, err);
          })
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('folio-') && k !== CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle same-origin requests.
  if (url.origin !== location.origin) return;

  // Bypass APIs, dynamic proxy, and client-side SPA route requests.
  if (
    url.pathname.includes('/api/') ||
    url.pathname.includes('/proxy') ||
    url.pathname.includes('/dynamic-proxy') ||
    (!url.pathname.includes('.') && url.pathname !== '/')
  ) {
    return;
  }

  // Stale-while-revalidate for navigations: serve the cached app shell
  // instantly (no white flash while the network fetch is in flight) and
  // refresh the cache in the background for the next load.
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('/index.html').then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const clone = response.clone();
              caches.open(CACHE).then((cache) => cache.put('/index.html', clone));
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  // Cache-first for static assets (JS bundles, CSS, fonts, images).
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;

      return fetch(request)
        .then((response) => {
          if (response && response.ok && request.method === 'GET') {
            const clone = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch((err) => {
          console.error(`[SW ${BUILD_ID}] fetch error for ${request.url}:`, err);
          return new Response('Network error', {
            status: 408,
            headers: { 'Content-Type': 'text/plain' },
          });
        });
    })
  );
});

