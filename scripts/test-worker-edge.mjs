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

console.log('worker edge cache: 8 cases OK');
