// sw.js — Atelnyo PWA service worker
//
// ⚠️ SUBSYSTEM BOUNDARY — this file is the OFFLINE FOUNDATION of the
// PWA, NOT the Installation Manager:
//
//   PWA System
//   ├── Manifest              → app identity (public/manifest.json)
//   ├── Service Worker        → THIS FILE: offline, caching, app shell
//   ├── Installation Manager  → install state/capability/prompt/fallback
//   │                            (src/pwa/installation/InstallationManager.js)
//   └── App Controller        → integration (App.jsx + UI)
//
// The ``install`` / ``activate`` events BELOW are the SERVICE WORKER
// LIFECYCLE (precache + cache cleanup) — they are NOT the PWA install
// flow. PWA install state (beforeinstallprompt, standalone detection,
// installed marker) lives exclusively in the Installation Manager;
// this file must never read or write it. SW registration itself is
// handled independently in index.html (with a dev-mode guard).
//
// Caching strategies:
//   • App shell (HTML navigation) — Network-first, cached copy as the
//     offline fallback. This is deliberate: index.html names the hashed
//     JS/CSS of ONE build, so a cache-first shell keeps pointing at
//     chunks the next deploy deleted → white screen / ChunkLoadError
//     reload loop. A returning online user must always get the current
//     shell; only an offline user falls back to the cached one.
//   • Hashed static assets (JS chunks, CSS) — Cache-first
//   • CDN fonts/icons — Stale-while-revalidate
//   • Content images — Network-first with cache fallback
//   • API responses — Pass through
//
// Background Sync: handles 'offline-queue' sync events. When the browser
// regains connectivity while the app is CLOSED, it fires the sync event;
// this SW tells all open clients to drain the queue, or if none are open,
// it fetches the queued URLs directly.

// Cache names use the ``atelnyo-`` prefix (Atelnyo brand migration). The
// activate handler below also purges legacy ``devrose-*`` caches so the
// controlled migration happens once, in place, without breaking offline.
const CACHE_VERSION = 'v10';
const APP_SHELL = `atelnyo-app-${CACHE_VERSION}`;
const STATIC_ASSETS = `atelnyo-static-${CACHE_VERSION}`;
const COURSE_IMAGES = `atelnyo-images-${CACHE_VERSION}`;

const PRECACHE_URLS = ['/', '/index.html', '/offline.html'];

// How long a navigation may wait for fresh HTML before the cached shell
// is served instead. Long enough for a slow mobile round trip, short
// enough that a dead network still paints instantly from cache.
const NETWORK_TIMEOUT_MS = 4000;

const CDN_ORIGINS = ['cdnjs.cloudflare.com','unsplash.com','via.placeholder.com','ui-avatars.com'];
const API_PATHS = ['/api/', '/ws/', '/dapi/'];
const STATIC_EXTS = ['.js','.css','.woff','.woff2','.ttf','.svg','.ico','.png','.jpg','.jpeg','.webp','.gif'];

// ─── Install ─────────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch((err) => console.warn('[sw] precache partial:', err.message)))
      .then(() => self.skipWaiting())
  );
});

// ─── Activate ────────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => (k.startsWith('atelnyo-') || k.startsWith('devrose-'))
                          && k !== APP_SHELL && k !== STATIC_ASSETS && k !== COURSE_IMAGES)
            .map((k) => { console.log('[sw] deleting old cache:', k); return caches.delete(k); })
      ))
      .then(() => self.clients.claim())
  );
});

// ─── App shell strategy ──────────────────────────────────────────
// Network-first for documents, with two guard rails:
//   1. only a successful (2xx/3xx) response may replace the cached shell,
//      so an outage page or a 404 from the host is never pinned for the
//      next visit;
//   2. after NETWORK_TIMEOUT_MS the cached shell is returned while the
//      request keeps running, so a slow/hung connection never blocks paint.
function offlineFallback(cache, request) {
  // Deep links (/store, /academy/…) are normally answered by the host with
  // index.html, so the cached ROOT shell is the right offline answer for
  // them — the app then boots and renders from its own caches. The static
  // offline page is only for a first visit that has no shell at all.
  return cache.match(request)
    .then((exact) => exact || cache.match('/'))
    .then((shell) => shell || cache.match('/offline.html'))
    .then((page) => page || new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title>' +
      '<p style="font-family:sans-serif;padding:24px">You are offline. Reconnect and reload.</p>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    ));
}

function networkFirstDocument(request) {
  return caches.open(APP_SHELL).then((cache) =>
    cache.match(request).then((cached) => {
      const TIMEOUT = Symbol('timeout');
      const network = fetch(request).then((response) => {
        // Store-only mode answers a closed route with a 302 to /store at the
        // edge. ``fetch`` follows redirects internally, which would serve the
        // Store's HTML at the OLD url — the app would boot on the closed route
        // and paint it before its own gate redirected, and the shell would be
        // cached under that url. Hand the redirect back to the browser so the
        // address bar and the document agree, and nothing stale is pinned.
        if (response && response.redirected && response.url) {
          return Response.redirect(response.url, 302);
        }
        // A host/proxy error page (5xx, 404) is NOT the app: never cache it
        // and never show it when a working shell is available.
        if (!response || !response.ok) return null;
        // Serve before the body is read, but cache a copy of it. A storage
        // failure must never fail the navigation.
        cache.put(request, response.clone()).catch(() => {});
        return response;
      }).catch(() => null);
      const timeout = new Promise((resolve) => setTimeout(() => resolve(TIMEOUT), NETWORK_TIMEOUT_MS));

      return Promise.race([network, timeout]).then((result) => {
        if (result === TIMEOUT) {
          // Slow network: paint from cache now, keep the request going.
          if (cached) return cached;
          // Nothing cached for this URL — wait for the request we already
          // started rather than firing a second one.
          return network.then((late) => late || offlineFallback(cache, request));
        }
        if (result) return result;
        if (cached) return cached;
        return offlineFallback(cache, request);
      });
    })
  );
}

// ─── Fetch ───────────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET
  if (request.method !== 'GET') return;

  // API / WebSocket — pass through
  if (API_PATHS.some((p) => url.pathname.startsWith(p))) return;

  // CDN fonts/icons — stale-while-revalidate
  if (CDN_ORIGINS.includes(url.origin)) {
    event.respondWith(
      caches.open(STATIC_ASSETS).then((cache) =>
        cache.match(request).then((cached) => {
          const fetched = fetch(request).then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          }).catch(() => cached);
          return cached || fetched;
        })
      )
    );
    return;
  }

  // Static assets (JS/CSS/images) — cache-first
  if (STATIC_EXTS.some((ext) => url.pathname.endsWith(ext))) {
    event.respondWith(
      caches.open(STATIC_ASSETS).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            // A chunk this deploy deleted is answered by the host's SPA
            // fallback with index.html. Never cache that under a .js key and
            // never hand it to the browser as a module: it fails with "Expected
            // a JavaScript-or-Wasm module script" and the app dies before React
            // can show anything. 404 is honest, and the next navigation takes
            // the network-first path to the current shell.
            const type = (response.headers.get('Content-Type') || '').toLowerCase();
            if (type.includes('text/html')) {
              console.warn('[sw] asset answered with HTML (stale shell):', request.url);
              return new Response('', { status: 404, statusText: 'Not Found' });
            }
            if (response.ok) cache.put(request, response.clone());
            return response;
          }).catch(() => {
            // Backend host unreachable / request failed (e.g. broken or
            // dead content-hosting URLs). Hand back a 504 instead of a
            // rejected promise — respondWith must never reject or the
            // page logs a raw "Failed to fetch" error.
            console.warn('[sw] static fetch failed:', request.url);
            return new Response('', { status: 504, statusText: 'Network error' });
          });
        })
      )
    );
    return;
  }

  // App shell (HTML navigation) — network-first, cache as offline fallback
  if (request.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(networkFirstDocument(request));
    return;
  }

  // Images — cache-first for S3/Filebase media (bandwidth savings)
  // Pre-signed URLs have query params, so match by pathname only
  if (/\.(png|jpg|jpeg|gif|webp|svg)$/.test(url.pathname) || 
      url.hostname.includes('s3.filebase.io') ||
      url.hostname.includes('s3.us-')) {
    event.respondWith(
      caches.open(COURSE_IMAGES).then((cache) => {
        // For S3 URLs, strip query params for cache key
        const cacheKey = url.hostname.includes('s3.') 
          ? new Request(url.origin + url.pathname, { method: 'GET' })
          : request;
        
        return cache.match(cacheKey).then((cached) => {
          if (cached) return cached;  // Cache hit — no bandwidth used!
          return fetch(request).then((response) => {
            if (response.ok) {
              // Cache for 30 days (max-age from ResponseCacheControl)
              cache.put(cacheKey, response.clone());
            }
            return response;
          }).catch(() => cache.match(cacheKey).then((m) =>
            // Miss even on the fallback — yield a 504 response instead
            // of undefined (respondWith(undefined) surfaces as a
            // "Failed to fetch" error in the page console).
            m || new Response('', { status: 504, statusText: 'Network error' })
          ));
        });
      })
    );
    return;
  }
});

// ─── Background Sync ─────────────────────────────────────────────
self.addEventListener('sync', (event) => {
  if (event.tag === 'offline-queue') {
    event.waitUntil(
      self.clients.matchAll().then((clients) => {
        if (clients.length) {
          clients.forEach((c) => c.postMessage({ type: 'DRAIN_OFFLINE_QUEUE' }));
        }
      })
    );
  }
});

// ─── Version query ───────────────────────────────────────────────
self.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_VERSION' && event.ports?.[0]) {
    event.ports[0].postMessage({ version: CACHE_VERSION });
  }
});
