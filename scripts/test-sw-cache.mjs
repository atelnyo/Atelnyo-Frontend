/**
 * scripts/test-sw-cache.mjs
 *
 * Regression tests for the PWA service worker's app-shell strategy
 * (public/sw.js).
 *
 * The shell (index.html) names the hashed JS/CSS of exactly ONE build. If
 * the SW hands a returning online user the cached shell after a deploy,
 * that shell asks for chunks the deploy deleted → ChunkLoadError / white
 * screen / reload loop. So the properties these tests pin down are:
 *
 *   • online navigation gets the CURRENT shell and refreshes the cache
 *   • offline / 5xx navigation falls back to the cached shell
 *   • a failed response never overwrites the cached shell
 *   • a hung connection paints the cached shell after the timeout, while
 *     the in-flight request continues (no second fetch)
 *   • with no cached shell, a slow network is still awaited exactly once
 *   • nothing cached + offline → a 503 page, never a rejected promise
 *   • hashed static assets stay cache-first (they are immutable)
 *   • API requests are never cached
 *
 * The SW is loaded in a vm sandbox with fake globals and manual timers, so
 * the 4s network timeout is exercised without waiting 4 seconds.
 *
 * Run with: npm run test:sw
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SW_PATH = new URL('../public/sw.js', import.meta.url);
const SW_CODE = fs.readFileSync(SW_PATH, 'utf8');

const ORIGIN = 'https://atelnyo.site';
const VERSION = 'v10';
const APP_SHELL = `atelnyo-app-${VERSION}`;
const STATIC_ASSETS = `atelnyo-static-${VERSION}`;

// ─── Sandbox ─────────────────────────────────────────────────────
const keyOf = (key) => (typeof key === 'string' ? new URL(key, ORIGIN).href : key.url);

function makeCaches() {
  const stores = new Map();
  const openStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async match(key) {
        const hit = store.get(keyOf(key));
        return hit ? hit.clone() : undefined;
      },
      async put(key, res) {
        store.set(keyOf(key), res.clone());
      },
      async addAll(urls) {
        for (const u of urls) {
          const href = keyOf(u);
          store.set(href, new Response(`precached:${href}`, { status: 200 }));
        }
      },
      _store: store,
    };
  };
  return {
    stores,
    openStore,
    api: {
      async open(name) { return openStore(name); },
      async match(key) {
        for (const store of stores.values()) {
          const hit = store.get(keyOf(key));
          if (hit) return hit.clone();
        }
        return undefined;
      },
      async keys() { return [...stores.keys()]; },
      async delete(name) { return stores.delete(name); },
    },
  };
}

function boot() {
  const handlers = new Map();
  const timers = [];
  const calls = { fetch: [], skipWaiting: 0, claim: 0 };
  const cacheState = makeCaches();
  let fetchImpl = async () => new Response('fresh', { status: 200 });

  const self = {
    addEventListener: (type, fn) => {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(fn);
    },
    skipWaiting: () => { calls.skipWaiting += 1; },
    clients: { claim: async () => { calls.claim += 1; }, matchAll: async () => [] },
    registration: {},
  };

  const context = vm.createContext({
    self,
    caches: cacheState.api,
    fetch: (...args) => {
      calls.fetch.push(String(args[0]?.url || args[0]));
      return fetchImpl(...args);
    },
    Response,
    Request,
    Headers,
    URL,
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  });
  vm.runInContext(SW_CODE, context, { filename: 'public/sw.js' });

  const flushTimers = () => {
    for (const fn of timers.splice(0)) fn();
  };
  const tick = async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r));
  };

  /** Starts the SW fetch handler; `response` is the respondWith promise (or undefined). */
  const start = (path, { mode, fetch: impl } = {}) => {
    if (impl) fetchImpl = impl;
    const url = path.startsWith('http') ? path : ORIGIN + path;
    const req = new Request(url, { method: 'GET' });
    if (mode) Object.defineProperty(req, 'mode', { value: mode });
    const event = {
      request: req,
      respondWith: (p) => { event.response = p; },
      waitUntil: () => {},
    };
    for (const fn of handlers.get('fetch') || []) fn(event);
    return event;
  };

  const request = async (path, opts) => {
    const { response } = start(path, opts);
    const res = response ? await response : undefined;
    await tick();
    return res;
  };

  const putIn = async (cacheName, path, body, status = 200) => {
    const cache = await cacheState.api.open(cacheName);
    await cache.put(ORIGIN + path, new Response(body, { status }));
    return cache;
  };
  const readFrom = async (cacheName, path) => {
    const cache = await cacheState.api.open(cacheName);
    const hit = await cache.match(ORIGIN + path);
    return hit ? hit.text() : null;
  };

  return { start, request, putIn, readFrom, flushTimers, tick, calls, cacheState, self, handlers };
}

const NAV = { mode: 'navigate' };

// 1. Online navigation → CURRENT shell wins, and the cache is refreshed.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/', 'OLD-BUILD');
  const res = await sw.request('/', { ...NAV, fetch: async () => new Response('NEW-BUILD', { status: 200 }) });
  assert.equal(await res.text(), 'NEW-BUILD', 'online navigation must get the current shell, not the cached one');
  assert.equal(await sw.readFrom(APP_SHELL, '/'), 'NEW-BUILD', 'the cached shell must be replaced by the new build');
  assert.equal(sw.calls.fetch.length, 1, 'one network request per navigation');
}

// 2. Offline navigation → cached shell.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/', 'CACHED-SHELL');
  const res = await sw.request('/store', {
    ...NAV,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.equal(await res.text(), 'CACHED-SHELL', 'offline navigation must fall back to the cached shell');
}

// 3. A 5xx must not overwrite the cached shell, and the cache is served.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/', 'CACHED-SHELL');
  const res = await sw.request('/', { ...NAV, fetch: async () => new Response('boom', { status: 500 }) });
  assert.equal(await res.text(), 'CACHED-SHELL', 'an error page must never replace the cached shell');
  assert.equal(await sw.readFrom(APP_SHELL, '/'), 'CACHED-SHELL', 'cached shell must survive a failed response');
}

// 4. Hung connection → cached shell after the timeout, request still in flight.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/', 'CACHED-SHELL');
  let release;
  const event = sw.start('/', {
    ...NAV,
    fetch: () => new Promise((resolve) => { release = () => resolve(new Response('LATE', { status: 200 })); }),
  });
  let settled = null;
  event.response.then((r) => { settled = r; });
  await sw.tick();
  assert.equal(settled, null, 'the cached shell must wait for the timeout, not for the hung network');
  sw.flushTimers();
  await sw.tick();
  assert.ok(settled, 'the timeout must settle the navigation');
  assert.equal(await settled.text(), 'CACHED-SHELL', 'a hung network must paint from cache');
  assert.equal(sw.calls.fetch.length, 1, 'the timeout must not re-fire the request');
  release();
  await sw.tick();
  assert.equal(await sw.readFrom(APP_SHELL, '/'), 'LATE', 'the late response still refreshes the cache');
}

// 5. No cached shell + slow network → awaited once, no duplicate request.
{
  const sw = boot();
  let release;
  const event = sw.start('/', {
    ...NAV,
    fetch: () => new Promise((resolve) => { release = () => resolve(new Response('SLOW-BUT-OK', { status: 200 })); }),
  });
  await sw.tick();
  sw.flushTimers();
  await sw.tick();
  release();
  const res = await event.response;
  assert.equal(await res.text(), 'SLOW-BUT-OK', 'with nothing cached the real page must still be delivered');
  assert.equal(sw.calls.fetch.length, 1, 'a slow navigation must not be fetched twice');
}

// 6. Nothing cached + offline → offline page or a 503, never a rejection.
{
  const sw = boot();
  const res = await sw.request('/', {
    ...NAV,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.ok(res, 'respondWith must always receive a Response');
  assert.equal(res.status, 503, 'with no cached shell the fallback is a 503 page');
  assert.match(await res.text(), /html/i, 'the fallback is HTML so the browser can paint it');

  const sw2 = boot();
  await sw2.putIn(APP_SHELL, '/offline.html', 'OFFLINE-PAGE');
  const res2 = await sw2.request('/account', {
    ...NAV,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.equal(await res2.text(), 'OFFLINE-PAGE', 'a precached offline page is preferred');
}

// 7. Hashed static assets stay cache-first.
{
  const sw = boot();
  await sw.putIn(STATIC_ASSETS, '/assets/index-a1b2c3.js', 'CHUNK');
  const res = await sw.request('/assets/index-a1b2c3.js', {
    fetch: async () => { throw new Error('must not hit the network'); },
  });
  assert.equal(await res.text(), 'CHUNK', 'an immutable chunk is served from cache');
  assert.equal(sw.calls.fetch.length, 0, 'a cached chunk must not touch the network');
}

// 8. API requests are never cached.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/api/courses/', 'STALE');
  const { response } = sw.start('/api/courses/', {});
  assert.equal(response, undefined, 'API calls must pass through to the browser');
  assert.equal(sw.calls.fetch.length, 0, 'the SW must not fetch API calls itself');
}

// 9. Install precaches the shell and asks to activate immediately.
{
  const sw = boot();
  const waits = [];
  for (const fn of sw.handlers.get('install') || []) fn({ waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  await sw.tick();
  assert.ok(await sw.readFrom(APP_SHELL, '/'), 'install must precache the root shell');
  assert.ok(await sw.readFrom(APP_SHELL, '/index.html'), 'install must precache index.html');
  assert.ok(await sw.readFrom(APP_SHELL, '/offline.html'), 'install must precache the offline page');
  assert.equal(sw.calls.skipWaiting, 1, 'a new shell must take over without a tab-local wait');
}

// 10. Store-only: a redirected navigation reaches the browser as a redirect.
//     Following it inside the SW would serve the Store's HTML at the old
//     URL — the app would boot on the closed route and paint it before its
//     own gate redirected — and would cache that shell under the old URL.
{
  const sw = boot();
  await sw.putIn(APP_SHELL, '/', 'CACHED-SHELL');
  const res = await sw.request('/', {
    ...NAV,
    fetch: async () => {
      const redirected = new Response('STORE-SHELL', { status: 200 });
      Object.defineProperty(redirected, 'redirected', { value: true });
      Object.defineProperty(redirected, 'url', { value: ORIGIN + '/store' });
      return redirected;
    },
  });
  assert.equal(res.status, 302, 'the edge redirect must reach the browser as a redirect');
  assert.equal(res.headers.get('Location'), ORIGIN + '/store');
  assert.equal(await sw.readFrom(APP_SHELL, '/'), 'CACHED-SHELL', 'a redirect must never be cached as the shell');
}

console.log('sw-cache: 10 scenarios passed');
