/**
 * Store cart — client-side state holding only { productId, variantId, quantity }.
 * Prices, stock and totals are NEVER stored here; the backend recalculates
 * them at order time, so client-side tampering cannot change what is charged.
 *
 * The cart belongs to ONE owner: guests keep the legacy key, every signed-in
 * account gets its own key. A shared browser therefore never hands one
 * account's cart to the next person who signs in, and signing in carries the
 * guest cart onto the account instead of dropping it.
 */

export const CART_STORAGE_KEY = 'atelnyo_store_cart_v1';
export const MAX_LINE_QUANTITY = 99;

const userCartKey = (userId) => `${CART_STORAGE_KEY}:u${userId}`;

function safeStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

// Restored from the stored session so the first paint after a reload already
// reads the right cart (the auth store writes that key).
function readStoredOwner() {
  const store = safeStorage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem('user') || 'null');
    const id = Number(parsed?.id);
    return Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

// null = guest
let ownerId = readStoredOwner();

const clampQty = (qty) => {
  const n = Math.floor(Number(qty));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_LINE_QUANTITY);
};

const sameLine = (a, b) =>
  a.productId === b.productId && (a.variantId ?? null) === (b.variantId ?? null);

const keyFor = () => (ownerId === null ? CART_STORAGE_KEY : userCartKey(ownerId));

/** The account the module is currently reading for (null = guest). */
export function cartOwner() {
  return ownerId;
}

/**
 * Point the cart at the signed-in account (or null for a guest).
 *
 * Signing in from a guest session carries those lines over, so items added
 * before login are not lost; the guest key is then cleared, which is what
 * keeps the next person on a shared browser from inheriting them. Signing out
 * returns to the device's (now empty) guest cart instead of the account's.
 *
 * Returns true when the owner actually changed.
 */
export function setCartOwner(userId, storage = safeStorage()) {
  const next = Number(userId) > 0 ? Number(userId) : null;
  if (next === ownerId) return false;
  const guestLines = ownerId === null ? loadCart(storage) : [];
  ownerId = next;
  if (next !== null && guestLines.length > 0) {
    let merged = loadCart(storage);
    guestLines.forEach((line) => {
      merged = addToCart(merged, {
        productId: line.productId,
        variantId: line.variantId,
        quantity: line.quantity,
      });
    });
    saveCart(merged, storage);
    try {
      storage?.removeItem(CART_STORAGE_KEY);
    } catch {
      // Nothing to clear.
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event('store-cart-changed'));
    } catch {
      // No listeners (SSR/tests) — nothing to notify.
    }
  }
  return true;
}

export function addToCart(items, { productId, variantId = null, quantity = 1 }) {
  const qty = clampQty(quantity);
  const next = { productId, variantId: variantId ?? null, quantity: qty };
  const idx = items.findIndex((it) => sameLine(it, next));
  if (idx === -1) return [...items, next];
  return items.map((it, i) =>
    i === idx ? { ...it, quantity: clampQty(it.quantity + qty) } : it,
  );
}

export function setQuantity(items, { productId, variantId = null, quantity }) {
  const target = { productId, variantId: variantId ?? null };
  return items.map((it) =>
    sameLine(it, target) ? { ...it, quantity: clampQty(quantity) } : it,
  );
}

export function removeFromCart(items, { productId, variantId = null }) {
  const target = { productId, variantId: variantId ?? null };
  return items.filter((it) => !sameLine(it, target));
}

export function cartCount(items) {
  return items.reduce((sum, it) => sum + clampQty(it.quantity), 0);
}

/** Restores the cart from storage; drops anything malformed. */
export function loadCart(storage = safeStorage()) {
  try {
    const raw = storage?.getItem(keyFor());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it) => it && Number.isFinite(Number(it.productId)))
      .map((it) => ({
        productId: Number(it.productId),
        variantId: it.variantId == null ? null : Number(it.variantId),
        quantity: clampQty(it.quantity),
      }));
  } catch {
    return [];
  }
}

export function saveCart(items, storage = safeStorage()) {
  try {
    storage?.setItem(keyFor(), JSON.stringify(items));
  } catch {
    /* storage unavailable (private mode) — cart stays in memory only */
  }
}
