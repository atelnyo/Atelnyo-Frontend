/**
 * Store catalogue cache — in-memory, short TTL.
 *
 * The listing used to start from skeletons every time: coming back from a
 * product, switching filters and back, or returning to /store inside the SPA
 * all re-fetched the page and re-rendered the skeleton grid. On a slow
 * connection that reads as "the catalogue never loads".
 *
 * The last successful page for each query lives here, so the products paint
 * immediately and the request still runs to refresh prices/stock in the
 * background (stale-while-revalidate). The listing also revalidates on
 * ``focus`` / ``visibilitychange`` / ``pageshow`` and on a short poll, so a
 * product published while the page is open shows up without a reload.
 * In-memory on purpose, like
 * ``productCache``: nothing is written to disk, private-mode browsers are
 * unaffected, and only public catalogue rows are stored — never orders,
 * addresses or account data.
 */
const TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 16;
const cache = new Map();

/** Cached listing for a query key, or null when missing/expired. */
export function readCatalog(key) {
  const hit = cache.get(key);
  if (!hit) {
    return null;
  }
  if (Date.now() - hit.at > TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}

/** Store a listing for a query key. Oldest entry is dropped past the cap. */
export function rememberCatalog(key, data) {
  if (!data || !Array.isArray(data.items)) {
    return data;
  }
  cache.set(key, { data, at: Date.now() });
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return data;
}

// ── Small side caches for the home page ───────────────────────────────
// Categories and the "New arrivals" rail are public, short-lived data that
// the listing remounts on every visit (listing → product → back), so a
// shopper used to wait for both requests again. Snapshotting them makes the
// return paint instant; the normal request still runs to refresh them.
const SIDE_TTL_MS = 5 * 60 * 1000;
let categoriesEntry = null;
let newArrivalsEntry = null;

function readSide(entry) {
  if (!entry) return null;
  if (Date.now() - entry.at > SIDE_TTL_MS) return null;
  return entry.data;
}

export function readCategories() {
  return readSide(categoriesEntry);
}

export function rememberCategories(data) {
  if (Array.isArray(data)) {
    categoriesEntry = { data, at: Date.now() };
  }
  return data;
}

export function readNewArrivals() {
  return readSide(newArrivalsEntry);
}

export function rememberNewArrivals(data) {
  if (Array.isArray(data)) {
    newArrivalsEntry = { data, at: Date.now() };
  }
  return data;
}

/** Test / account-switch helper — public catalogue data only. */
export function clearCatalog() {
  cache.clear();
  categoriesEntry = null;
  newArrivalsEntry = null;
}

// ── "A product was just published" ─────────────────────────────────────
// A shopper who already has /store open must not need a reload to see a
// newly published product. Same-origin tabs are told through a localStorage
// write: the `storage` event only fires in the OTHER tabs, which is exactly
// the audience (the publishing tab itself already navigates to the product).
// Nothing is cached here — subscribers revalidate their own listing.
const CHANGE_KEY = 'atelnyo:store-catalog-changed';

export function notifyCatalogChanged() {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CHANGE_KEY, String(Date.now()));
  } catch {
    // Private mode / storage disabled: the visibility poll still refreshes.
  }
}

/** Run ``handler`` when another tab announces a catalogue change. */
export function subscribeCatalogChanged(handler) {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const onStorage = (event) => {
    if (event.key === CHANGE_KEY) {
      handler();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

export default {
  readCatalog, rememberCatalog, clearCatalog,
  notifyCatalogChanged, subscribeCatalogChanged,
};
