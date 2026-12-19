/**
 * Warm the Store route chunks after the first screen is usable.
 *
 * Every Store page is a React.lazy chunk, so the first click on Cart, Account
 * or About paid for a JS download before the page could paint. Loading those
 * chunks during idle time (never on data-saver / 2G, never in tests) makes
 * navigation feel instant without slowing the first render.
 */
const LOADERS = [
  () => import('./StoreCartPage'),
  () => import('./StoreAccountPage'),
  () => import('./StoreLoginPage'),
  () => import('./StoreFavoritesPage'),
  () => import('./StoreInfoPage'),
];

let started = false;

function isSlowConnection() {
  const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
  return Boolean(
    conn && (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g'),
  );
}

export function prefetchStoreRoutes() {
  if (started) return;
  if (typeof window === 'undefined') return;
  if (import.meta.env?.MODE === 'test') return;
  if (isSlowConnection()) return;
  started = true;

  const run = () => {
    LOADERS.forEach((load) => {
      load().catch(() => {
        // A failed warm-up must never break the Store; the real click retries.
      });
    });
  };

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 2500 });
  } else {
    window.setTimeout(run, 1200);
  }
}

export default prefetchStoreRoutes;
