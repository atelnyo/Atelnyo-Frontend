/**
 * src/services/platformMode.js
 *
 * The owner's "Store-only" launch switch, as the frontend sees it.
 *
 * When the platform runs as a Store-only shop (admin panel → Platform
 * access), the backend closes every non-Store API with
 * ``code: 'platform_store_only'`` and this module tells the router to
 * send every non-Store route to /store. The backend is the security
 * boundary; this is the navigation/UX half of the same switch.
 *
 * Failure behaviour: a failed config fetch keeps the LAST known mode.
 * Guessing ``full`` would flash the whole platform open during an API
 * outage, and guessing ``store_only`` would hide the platform after the
 * owner reopened it — both are worse than staying put.
 */
import api from './api';
import { getPublicConfig } from './publicConfig';

let state = { mode: 'full', reopenTarget: '', allowStudio: true };
const listeners = new Set();
// Shared in-flight default load: App, ThemeContext and Header all ask for
// the mode at boot — one network round-trip serves them all.
let inflightLoad = null;

function normalize(data) {
  return {
    mode: data?.platform_mode === 'store_only' ? 'store_only' : 'full',
    reopenTarget: typeof data?.reopen_target === 'string' ? data.reopen_target.trim() : '',
    // A seller still has to add products to the Store, so Studio ships open
    // by default; the owner can close it from the same panel section.
    allowStudio: data?.store_only_allow_studio !== false,
  };
}

function publish(next) {
  if (
    next.mode === state.mode
    && next.reopenTarget === state.reopenTarget
    && next.allowStudio === state.allowStudio
  ) {
    return;
  }
  state = next;
  listeners.forEach((fn) => {
    try { fn(state); } catch (_) { /* a listener must never break the switch */ }
  });
}

/** Current mode — read synchronously by render code. */
export function platformModeState() {
  return state;
}

/** True while the platform is closed except for the Store. */
export function isStoreOnly() {
  return state.mode === 'store_only';
}

/** Subscribe to mode changes (returns the unsubscribe function). */
export function subscribeToPlatformMode(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Resolve the mode from `/api/config/public/` (cached by publicConfig).
 * ``force`` bypasses the cache — used right after the admin flips it.
 */
export async function loadPlatformMode({ force = false } = {}) {
  if (!force && inflightLoad) return inflightLoad;
  const run = (async () => {
    try {
      // /api/platform-mode/ first: it resolves the mode with NO database when
      // the DB is unavailable (falls back to the server's PLATFORM_MODE env
      // var), so the switch still reaches the browser during a quota outage.
      const res = await api.get(
        'platform-mode/',
        force ? { params: { _: Date.now() } } : undefined,
      );
      publish(normalize(res?.data));
      return state;
    } catch (_) {
      // Older deployments that predate the endpoint, or a proxy error.
      try {
        publish(normalize(await getPublicConfig({ force })));
      } catch (_) {
        // Keep the last known mode (see the module docstring).
      }
    }
    return state;
  })();
  if (!force) {
    inflightLoad = run;
    run.finally(() => { if (inflightLoad === run) inflightLoad = null; });
  }
  return run;
}

/** Test seam: drop the module state back to "everything open". */
export function resetPlatformModeForTest() {
  state = { mode: 'full', reopenTarget: '', allowStudio: true };
  listeners.clear();
}
