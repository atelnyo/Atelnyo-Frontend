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
 * background (stale-while-revalidate). In-memory on purpose, like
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

/** Test / account-switch helper — public catalogue data only. */
export function clearCatalog() {
  cache.clear();
}

export default { readCatalog, rememberCatalog, clearCatalog };
