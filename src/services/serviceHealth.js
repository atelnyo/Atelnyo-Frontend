/**
 * src/services/serviceHealth.js
 *
 * Circuit breaker for the API.
 *
 * When the backend is down (TiDB quota, Render restart, DNS, a proxy
 * error…) every page still fires 8–18 reads, each one sitting on the
 * 45 s client timeout before it fails. The UI then spends minutes
 * showing spinners instead of telling the user what happened, and the
 * server keeps receiving traffic during the outage.
 *
 * After FAILURE_THRESHOLD failed reads inside WINDOW_MS we declare the
 * API down: `isDown()` returns true, the axios request interceptor
 * fails reads immediately (see api.js), and the ServiceStatusBanner
 * explains it. Traffic is allowed through again after WINDOW_MS — one
 * probe request at a time — and the first success closes the breaker.
 */

/** Consecutive read failures that mean "the API as a whole is gone". */
export const FAILURE_THRESHOLD = 4;
/** How long we fast-fail reads before letting a probe through. */
export const WINDOW_MS = 20000;

export const SERVICE_HEALTH_EVENT = 'atelnyo:service:health';

let failureTimes = [];
let downSince = 0;
let probeStartedAt = 0;
let maintenance = null;
let outage = null;

function dispatch(detail) {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(SERVICE_HEALTH_EVENT, { detail }));
  } catch (_) { /* CustomEvent unavailable — banner just stays put */ }
}

/**
 * Failures that say nothing about the API being down: the user's own
 * cancelled requests, auth failures, missing resources and rate limits.
 */
export function isIgnorableFailure(err) {
  if (!err) return true;
  if (err.isServiceUnavailable) return true; // our own fast-fail
  const code = err.code || '';
  if (code === 'ERR_CANCELED' || code === 'ERR_CANCEL') return true;
  if (err.name === 'CanceledError' || err.name === 'AbortError') return true;
  const status = err.response?.status;
  if (!status) return false; // network error / timeout → real
  if (status === 401 || status === 403 || status === 404) return true;
  if (status === 429) return true; // throttled, not broken
  return false;
}

/** True while reads should be failed fast instead of sent. */
export function isDown(now = Date.now()) {
  if (!downSince) return false;
  if (now - downSince < WINDOW_MS) return true;
  // Window elapsed: let exactly one request through to probe recovery.
  if (!probeStartedAt || now - probeStartedAt > WINDOW_MS) {
    probeStartedAt = now;
    return false;
  }
  return true;
}

/**
 * Open the breaker immediately when the SERVER says it is unavailable.
 *
 * A 503 that carries a stable code (`db_quota_exhausted`, database_error)
 * is a declaration, not a guess: every read will fail the same way. Waiting
 * for FAILURE_THRESHOLD more rejections would only make the banner late and
 * send traffic into an outage that already announced itself.
 *
 * `retryAfterSeconds` is informational (the banner can say "in a moment");
 * the breaker still probes every WINDOW_MS, because a provider quota or a
 * restart can clear long before the advertised delay.
 */
export function declareOutage({ code = 'unavailable', retryAfterSeconds = 0, now = Date.now() } = {}) {
  outage = { code, retryAfterSeconds, since: now };
  downSince = now;
  probeStartedAt = 0;
  dispatch({ down: true, since: now, outage });
}

/** Record a failed request. Returns the resulting down state. */
export function noteFailure(err, now = Date.now()) {
  if (isIgnorableFailure(err)) return isDown(now);
  if (downSince) {
    downSince = now; // still broken — restart the fast-fail window
    probeStartedAt = 0;
    return true;
  }
  failureTimes = failureTimes.filter((t) => now - t <= WINDOW_MS);
  failureTimes.push(now);
  if (failureTimes.length >= FAILURE_THRESHOLD) {
    downSince = now;
    probeStartedAt = 0;
    dispatch({ down: true, since: now, failures: failureTimes.length });
    return true;
  }
  return false;
}

/** Record a successful request; closes the breaker if it was open. */
export function noteSuccess() {
  const wasDown = !!downSince || probeStartedAt > 0 || !!outage;
  failureTimes = [];
  downSince = 0;
  probeStartedAt = 0;
  outage = null;
  if (wasDown) dispatch({ down: false, outage: null });
}

/** Forget everything (manual "try again"). */
export function reset() {
  failureTimes = [];
  downSince = 0;
  probeStartedAt = 0;
  outage = null;
}

export function setMaintenance(scope = 'read_only') {
  maintenance = { scope, since: Date.now() };
  dispatch({ down: false, maintenance });
}

export function clearMaintenance() {
  maintenance = null;
  dispatch({ down: false, maintenance: null });
}

/** Current state, for the banner's first render and for tests. */
export function snapshot(now = Date.now()) {
  return {
    down: isDown(now),
    recentFailures: failureTimes.length,
    maintenance,
    outage,
  };
}
