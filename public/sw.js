/* dropFile service worker — caches only the app shell so the UI opens fast (and
   still loads if the connection briefly drops). It NEVER touches /api/ or
   /socket.io/ responses: transfers, uploads and downloads always go straight
   to the local server. Bump CACHE_VERSION when shell assets change. */
const CACHE_VERSION = 'v10';
const CACHE_NAME = `dropfile-shell-${CACHE_VERSION}`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/style.css',
  '/js/theme-init.js',
  '/js/i18n.js',
  '/js/app.js',
  '/js/core.js',
  '/js/home.js',
  '/js/scanner.js',
  '/js/sender.js',
  '/js/tv.js',
  '/js/receiver.js',
  '/js/room.js',
  '/vendor/jsQR.js',
  '/vendor/socket.io.min.js',
  '/fonts/vazirmatn-arabic.woff2',
  '/fonts/vazirmatn-latin.woff2',
  '/fonts/vazirmatn-latin-ext.woff2',
  '/fonts/vazirmatn-extra.woff2',
  '/icons/logo.svg',
  '/icons/favicon-32.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png'
];

const STATIC_PREFIXES = ['/css/', '/js/', '/fonts/', '/icons/', '/vendor/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            const response = await fetch(url, { cache: 'reload' });
            if (response && response.ok) await cache.put(url, response);
          } catch {
            // A missing optional asset must not break installation.
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

function isBypassed(url) {
  return (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname === '/sw.js'
  );
}

function isStaticAsset(url) {
  return url.pathname === '/manifest.webmanifest' || STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (isBypassed(url)) return;

  // Page navigations: network first, fall back to the cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put('/index.html', response.clone()).catch(() => {});
          }
          return response;
        } catch {
          const cache = await caches.open(CACHE_NAME);
          const cached = (await cache.match('/index.html')) || (await cache.match('/'));
          if (cached) return cached;
          return new Response('<!doctype html><html lang="en" dir="ltr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>dropFile</title><body style="font-family:Tahoma;padding:2rem;text-align:center">The host app is not reachable. Check your network connection and try again.<br><span lang="fa" dir="rtl">برنامه میزبان در دسترس نیست. اتصال شبکه را بررسی کن و دوباره تلاش کن.</span></body></html>', {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        }
      })()
    );
    return;
  }

  // Static shell assets: serve from cache immediately, refresh in the background.
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
            return response;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(network);
          return cached;
        }
        const fresh = await network;
        return fresh || new Response('', { status: 504, statusText: 'Offline' });
      })()
    );
  }
});
