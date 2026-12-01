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

// 11. store_only: the root is redirected too (a visitor typing atelnyo.site).
res = await hit(page('/'));
assert.equal(res.status, 302, 'the root must land on the Store, not on the home page');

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

console.log('worker edge cache: 8 cases OK');
console.log('worker store-only gate: 9 cases OK');
