/**
 * src/services/publicConfig.js
 *
 * One cached fetch for `GET /api/config/public/`.
 *
 * Five independent modules (Firebase init, Google auth, reCAPTCHA,
 * HeadInjector, the password modal) each used to call that endpoint on
 * their own, so a single Store page load hit it three times and every
 * extra call is a full round trip on the critical path. The payload is
 * platform-wide, read-only and changes rarely, so it is shared here:
 *
 *   • concurrent callers share one in-flight request
 *   • the result is reused for TTL_MS
 *   • a failed refetch falls back to the last good copy
 *
 * Callers keep their own best-effort behaviour: `getPublicConfig()`
 * rejects only when there is no cached copy to fall back on.
 */
import api from './api';

const TTL_MS = 5 * 60 * 1000;

let cache = null; // { data, at }
let inflight = null;

export function getPublicConfig({ force = false } = {}) {
  const fresh = !force && cache && (Date.now() - cache.at) < TTL_MS;
  if (fresh) {
    return Promise.resolve(cache.data);
  }
  if (!force && inflight) {
    return inflight;
  }
  inflight = api.get('config/public/')
    .then((res) => {
      const data = res?.data || {};
      cache = { data, at: Date.now() };
      return data;
    })
    .catch((err) => {
      inflight = null;
      if (cache) {
        // Serve the last good copy rather than losing the config because
        // of one flaky request.
        return cache.data;
      }
      throw err;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Drop the cached copy (tests, or after a config save). */
export function clearPublicConfig() {
  cache = null;
  inflight = null;
}
