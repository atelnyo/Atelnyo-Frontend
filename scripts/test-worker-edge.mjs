/**
 * scripts/test-worker-edge.mjs
 *
 * Regression tests for the worker's shared edge cache of anonymous public
 * API reads (worker/worker.js — EDGE_CACHE_PATHS).
 *
 * The cache exists because the database bills per request unit and an
 * exhausted quota rejects every new connection. Its ONLY safety property
 * that matters is that a page can never be served another user's data, so
 * these tests pin that down:
 *
 *   • identical anonymous GETs reach the API once
 *   • Authorization / Cookie requests always reach the API
 *   • mutations are never cached
 *   • non-allowlisted endpoints are never cached
 *   • error responses are never cached
 *   • both host shapes (api.atelnyo.site and atelnyo.site/api/…) cache
 *
 * Run with: npm run test:worker
 */
import assert from 'node:assert/strict';

let fetchCalls = [];
globalThis.fetch = async (u) => {
  fetchCalls.push(String(u));
  return new Response(JSON.stringify({ ok: 1 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
};

function useFreshCache() {
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(req) {
        const hit = store.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        store.set(req.url, res.clone());
      },
    },
  };
}
useFreshCache();

const worker = (await import('../worker/worker.js')).default;
const env = { ASSETS: { fetch: async () => new Response('asset') } };

let pending = [];
const ctx = { waitUntil: (p) => { pending.push(p); } };
const flush = async () => { await Promise.all(pending); pending = []; };
const api = (path, { method = 'GET', headers = {} } = {}) =>
  new Request('https://api.atelnyo.site' + path, { method, headers });
const frontend = (path) => new Request('https://atelnyo.site' + path, { method: 'GET' });

const hit = async (request) => {
  const res = await worker.fetch(request, env, ctx);
  await flush();
  return res;
};

// 1. Two identical anonymous GETs → one backend call.
fetchCalls = [];
useFreshCache();
await hit(api('/api/courses/'));
await hit(api('/api/courses/'));
assert.equal(fetchCalls.length, 1, `identical GET should hit the API once, got ${fetchCalls.length}`);

// 2. Authorization always bypasses the cache.
fetchCalls = [];
await hit(api('/api/courses/', { headers: { Authorization: 'Bearer x' } }));
assert.equal(fetchCalls.length, 1, 'Authorization request must not be served from cache');

// 3. Cookie always bypasses the cache.
fetchCalls = [];
await hit(api('/api/courses/', { headers: { Cookie: 'sessionid=1' } }));
assert.equal(fetchCalls.length, 1, 'Cookie request must not be served from cache');

// 4. Mutations are never cached.
fetchCalls = [];
await hit(api('/api/courses/', { method: 'POST' }));
assert.equal(fetchCalls.length, 1, 'POST must not be cached');

// 5. Endpoints outside the allowlist are never cached.
fetchCalls = [];
await hit(api('/api/me/'));
await hit(api('/api/me/'));
assert.equal(fetchCalls.length, 2, '/api/me/ must not be cached');

// 5b. The Store catalog is never edge-cached. A 60s stale listing would hide
// a product that was just published, and the shopper has no reload cue (see
// EDGE_CACHE_EXCLUDES in worker.js).
fetchCalls = [];
useFreshCache();
await hit(api('/api/marketplace/products/?page_size=1'));
await hit(api('/api/marketplace/products/?page_size=1'));
await hit(api('/api/marketplace/products/42/related/'));
assert.equal(fetchCalls.length, 3, 'Store catalog reads must always reach the API');

// 6. A different query string is a different cache entry.
fetchCalls = [];
useFreshCache();
await hit(api('/api/courses/?q=abc'));
assert.equal(fetchCalls.length, 1);
const same = await hit(api('/api/courses/?q=abc'));
assert.equal(same.status, 200, 'cached response keeps its status');

// 7. Errors are never cached.
globalThis.fetch = async (u) => {
  fetchCalls.push(String(u));
  return new Response('boom', { status: 500 });
};
fetchCalls = [];
useFreshCache();
await hit(api('/api/explore/music/'));
await hit(api('/api/explore/music/'));
assert.equal(fetchCalls.length, 2, '500 must not be cached');

// 8. The frontend host shape (/api/* on atelnyo.site) caches too.
let frontCalls = 0;
globalThis.fetch = async () => {
  frontCalls += 1;
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
};
useFreshCache();
await hit(frontend('/api/courses/'));
await hit(frontend('/api/courses/'));
assert.equal(frontCalls, 1, `frontend host /api should cache, got ${frontCalls} calls`);

// ─── Store-only gate ──────────────────────────────────────────────
// The switch must be invisible: a closed route is answered with a 302 at
// the edge, so the browser never renders the platform and then swaps it
// for the Store. These cases pin the two ways that can go wrong — a
// visitor let through, or the whole site closed because the API blinked.
const page = (path) => new Request('https://atelnyo.site' + path, {
  headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
});

function mockModeBackend(mode, { allowStudio = true, fail = false } = {}) {
  globalThis.fetch = async (u) => {
    if (String(u).includes('/api/platform-mode/')) {
      if (fail) throw new Error('backend down');
      return new Response(
        JSON.stringify({ platform_mode: mode, store_only_allow_studio: allowStudio }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('spa-shell', { status: 200, headers: { 'Content-Type': 'text/html' } });
  };
}

// 9. store_only: a closed route is redirected before any HTML is sent.
useFreshCache();
mockModeBackend('store_only');
let res = await hit(page('/explore'));
assert.equal(res.status, 302, 'a closed route must redirect at the edge');
assert.equal(res.headers.get('Location'), '/store');
assert.equal(res.headers.get('Cache-Control'), 'no-store', 'the redirect must not outlive the switch');

// 10. store_only: the Store itself is served normally.
res = await hit(page('/store'));
assert.equal(res.status, 200, 'the Store must stay reachable');

// 11. store_only: the root is redirected too (a visitor typing atelnyo.site),
// and PERMANENTLY: `/` is the address that should carry the Store's authority
// for this whole phase. Closed modules keep their 302 (case 9) — those URLs
// come back when the platform reopens and must not be reported as permanently moved.
res = await hit(page('/'));
assert.equal(res.status, 301, 'the root must consolidate on /store with a 301');
assert.equal(res.headers.get('Location'), '/store');

// 12. store_only: Studio follows store_only_allow_studio.
res = await hit(page('/studio'));
assert.equal(res.status, 200, 'Studio stays open while store_only_allow_studio is on');
useFreshCache();
mockModeBackend('store_only', { allowStudio: false });
res = await hit(page('/studio'));
assert.equal(res.status, 302, 'Studio closes when store_only_allow_studio is off');

// 13. store_only: the buyer's order history stays reachable.
useFreshCache();
mockModeBackend('store_only');
res = await hit(page('/business/orders/mine'));
assert.equal(res.status, 200, 'My orders is part of the shop, not of the closed platform');

// 14. full: nothing is redirected.
useFreshCache();
mockModeBackend('full');
res = await hit(page('/explore'));
assert.equal(res.status, 200, 'full mode must never redirect');

// 15. A failing mode read fails OPEN — an edge hiccup must not close the site.
useFreshCache();
mockModeBackend('store_only', { fail: true });
res = await hit(page('/explore'));
assert.equal(res.status, 200, 'an unreachable API must leave the platform open');

// 16. Non-navigation requests (manifest, service worker, JSON) are never
// redirected — they are not pages, and a 302 would break the Store's own PWA.
useFreshCache();
mockModeBackend('store_only');
res = await hit(new Request('https://atelnyo.site/manifest.json', {
  headers: { Accept: 'application/manifest+json', 'Sec-Fetch-Mode': 'cors' },
}));
assert.equal(res.status, 200, 'a non-navigation request must never be redirected');

// 17. store_only: the emailed sign-up verification link opens. A shopper who
// just created an account to check out follows that link from their inbox;
// redirecting it to /store would report an unverified address forever.
useFreshCache();
mockModeBackend('store_only');
res = await hit(page('/verify-email?token=abc'));
assert.equal(res.status, 200, '/verify-email must stay reachable in Store-only mode');

// 18. store_only: the buyer's account page — order history and delivery
// tracking — is served by the Store template and linked from the Store
// header ("My orders" / account icon). GLOBAL.md promises orders live at
// /account, so redirecting it sent the shopper in a loop back to /store.
useFreshCache();
mockModeBackend('store_only');
res = await hit(page('/account'));
assert.equal(res.status, 200, '/account must stay reachable in Store-only mode');
res = await hit(page('/account/orders/42'));
assert.equal(res.status, 200, 'the order detail / delivery tracking page must stay reachable');
// The short link receipts and support replies hand out renders the same page.
res = await hit(page('/order/42'));
assert.equal(res.status, 200, '/order/<id> must stay reachable in Store-only mode');

// 19. store_only: the Store footer's contact page. It is linked from every
// Store page and from the order detail's "Contact support"; it is static
// (mailto only), so a closed API does not make it a closed page.
useFreshCache();
mockModeBackend('store_only');
res = await hit(page('/contact'));
assert.equal(res.status, 200, '/contact must stay reachable in Store-only mode');

// 20. store_only: a crawler at /store gets the PRERENDERED catalog, not the
// generic SPA shell. The shell carries the platform title, no products and
// no canonical — the reason the Store never entered the index.
useFreshCache();
globalThis.fetch = async (u) => {
  if (String(u).includes('/api/platform-mode/')) {
    return new Response(
      JSON.stringify({ platform_mode: 'store_only', store_only_allow_studio: true }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  if (String(u).includes('/api/ssr/store/')) {
    return new Response('<html><title>Atelnyo Store</title></html>', {
      status: 200, headers: { 'Content-Type': 'text/html' },
    });
  }
  return new Response('spa-shell', { status: 200, headers: { 'Content-Type': 'text/html' } });
};
res = await hit(new Request('https://atelnyo.site/store', {
  headers: {
    'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Sec-Fetch-Mode': 'navigate',
    Accept: 'text/html',
  },
}));
const botBody = await res.text();
assert.equal(res.status, 200);
assert.ok(botBody.includes('Atelnyo Store'), `expected the prerendered catalog, got ${botBody.slice(0, 40)}`);

// 9. A chunk this deploy deleted must never come back as HTML. The asset
// handler's SPA fallback answers a missing file with index.html, and the
// browser then refuses the module ("MIME type text/html") — a white screen.
// The worker answers a real, uncached 404 instead.
const htmlFallbackEnv = {
  ASSETS: {
    fetch: async () => new Response('<html>shell</html>', {
      status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }),
  },
};
const missing = await worker.fetch(frontend('/assets/index-OLD123.js'), htmlFallbackEnv, ctx);
assert.equal(missing.status, 404, 'a missing chunk must 404, not serve the SPA shell');
assert.ok(!(missing.headers.get('Content-Type') || '').includes('html'),
  'a missing chunk must not be served as text/html');
assert.equal(missing.headers.get('Cache-Control'), 'no-store');

// 10. A real chunk passes through with its MIME type intact.
const realAssetEnv = {
  ASSETS: {
    fetch: async () => new Response('export default 1;', {
      status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8' },
    }),
  },
};
const realAsset = await worker.fetch(frontend('/assets/index-new.js'), realAssetEnv, ctx);
assert.equal(realAsset.status, 200);
assert.ok((realAsset.headers.get('Content-Type') || '').startsWith('text/javascript'),
  `a real chunk keeps its MIME type, got ${realAsset.headers.get('Content-Type')}`);

console.log('worker edge cache: 9 cases OK');
console.log('worker store-only gate: 12 cases OK');
console.log('worker asset fallback: 2 cases OK');
