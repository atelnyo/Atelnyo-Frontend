/**
 * A favorite intent captured while signed out.
 *
 * The heart sends visitors to /store/login?next=…; without this the click is
 * lost and they have to press the heart again after signing in. Only the
 * product id is kept, and only for a short while, so an abandoned sign-in
 * never saves a favorite days later.
 */
const KEY = 'atelnyo.store.pending-favorite.v1';
const TTL_MS = 30 * 60 * 1000;

function storage() {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function rememberPendingFavorite(productId) {
  const id = Number(productId);
  if (!Number.isFinite(id) || id <= 0) return;
  try {
    storage()?.setItem(KEY, JSON.stringify({ productId: id, at: Date.now() }));
  } catch {
    // Private mode / quota: the click simply is not queued.
  }
}

export function clearPendingFavorite() {
  try {
    storage()?.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/** True (and consumed) when this product is the one the visitor tried to save. */
export function consumePendingFavorite(productId) {
  const store = storage();
  if (!store) return false;
  let raw = null;
  try {
    raw = store.getItem(KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || !Number.isFinite(Number(parsed.at))) {
    clearPendingFavorite();
    return false;
  }
  if (Date.now() - Number(parsed.at) >= TTL_MS) {
    clearPendingFavorite();
    return false;
  }
  if (String(parsed.productId) !== String(productId)) {
    return false;
  }
  clearPendingFavorite();
  return true;
}
