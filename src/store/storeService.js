/**
 * storeService — thin Store-scoped wrapper over the existing marketplace API.
 * All prices, stock and totals come from the backend; this module never
 * computes authoritative values.
 */
import api, { retryGet, interactionService } from '../services/api';

// The two reads that ARE the storefront's first screen (the listing and a
// product page) get the resilient path:
//
//   • retries — the first visit after a quiet period wakes the API (Render
//     spins the service down), and the waking requests come back as
//     timeouts or 502/503/504 before the process is ready. Every other
//     module retries transient failures; the shop had no retry at all, so
//     the very first shopper saw "Products could not be loaded" and had to
//     press Try again themselves.
//   • 20s per attempt — long enough for a warm request, short enough that a
//     hung cold start is abandoned and retried inside one page load.
//   • skipServiceBreaker — the global breaker fast-fails reads after a few
//     failures elsewhere. Applied to the Store it would answer for the
//     shop's own request without ever trying it.
const STORE_FIRST_SCREEN = Object.freeze({
  retries: 2,
  timeout: 20000,
  skipServiceBreaker: true,
});

function guestHeaders(guestToken) {
  return guestToken ? { headers: { 'X-Guest-Order-Token': guestToken } } : undefined;
}

const ORDER_LANGS = ['ht', 'en', 'fr', 'es'];

// One rail event, in the shape ``POST /api/analytics/interaction/`` expects.
// ``source`` is what makes the rail measurable on its own (see
// marketplace/services/rail_metrics.py), so every rail event carries it.
function railEvent(productId, event) {
  return {
    item_type: 'product',
    item_id: productId,
    action: event === 'click' ? 'card_click' : 'card_impression',
    source: 'product_related',
    metadata: { rail: 'related' },
  };
}

/**
 * Active interface language, sent with the order so guest emails (receipt,
 * shipping, delivery, claim link) render in the language the shopper used.
 */
function currentLanguage() {
  try {
    const stored = String(localStorage.getItem('atelnyo_lang') || '')
      .slice(0, 2)
      .toLowerCase();
    if (ORDER_LANGS.includes(stored)) return stored;
  } catch {
    // Private-mode storage can throw; the app default still applies.
  }
  return 'en';
}

export const storeService = {
  listProducts: (params) => retryGet('marketplace/products/', params, STORE_FIRST_SCREEN),
  // Ranked "Trending now" feed for the Store home shelf: recent paid
  // demand, Bayesian rating and freshness (max 6 products).
  listTrending: (limit = 6) => retryGet(
    'marketplace/products/trending/',
    { limit },
    STORE_FIRST_SCREEN,
  ),
  // Newest live products — fallback for listTrending on an older backend.
  listNewArrivals: (limit = 6) => retryGet(
    'marketplace/products/',
    { ordering: '-created_at', page_size: limit },
    STORE_FIRST_SCREEN,
  ),
  // "Has the Store changed?" — ~60 bytes, memoised 30s on the server. The
  // open grid polls this instead of refetching the whole catalogue every
  // 45s: one page of products per tab per poll was the shop's largest
  // needless read. See marketplace/views/store_version.py.
  catalogVersion: () => api.get('marketplace/store-version/'),
  listCategories: (signal) => api.get('categories/', {
    params: { scope: 'product' },
    ...(signal ? { signal } : {}),
  }),
  getProduct: (slugOrId) =>
    retryGet(`marketplace/products/${encodeURIComponent(slugOrId)}/`, undefined, STORE_FIRST_SCREEN),
  // Up to 8 live products related by category (seller fallback).
  listRelated: (id) => api.get(`marketplace/products/${encodeURIComponent(id)}/related/`),
  // Rail analytics — one impression per card rendered, one click per opened
  // card. Guests are fine: interactionService attaches their persisted
  // anon_key, and both land under source 'product_related' so the rail's
  // CTR and its conversions are measurable on their own. Fire-and-forget:
  // a failed event never blocks shopping.
  trackRailEvent: (productId, event) => interactionService.log(railEvent(productId, event)),
  // The whole rail in ONE request. ``/analytics/interaction/`` already accepts
  // a list (capped at 50 per batch), so eight separate ``card_impression``
  // POSTs per product page were eight round trips for a single render — on a
  // page whose whole point is being cheap to watch.
  trackRailImpressions: (productIds) => {
    const entries = (productIds || [])
      .filter((id) => id != null)
      .map((id) => railEvent(id, 'impression'));
    if (!entries.length) {
      return Promise.resolve();
    }
    return interactionService.log(entries);
  },
  // One seller's live catalog (the catalog API filters on seller username).
  listSellerProducts: (username, params) => api.get('marketplace/products/', {
    params: { seller: username, ...(params || {}) },
  }),
  // Shop identity for the seller storefront. Best-effort: a seller without
  // a public creator profile 404s and the page falls back to @username.
  getSellerProfile: (username) => api.get(
    `creator-profiles/${encodeURIComponent(username)}/`,
  ),
  // Guests pass { email, name }; signed-in buyers pass nothing.
  createOrder: (items, guest, shippingAddress, shippingMethod) =>
    api.post('marketplace/orders/', {
      items,
      hold_payment: true,
      language: currentLanguage(),
      ...(guest ? { guest_email: guest.email, guest_name: guest.name } : {}),
      ...(shippingAddress ? { shipping_address: shippingAddress } : {}),
      ...(shippingMethod ? { shipping_method: shippingMethod } : {}),
    }),
  quoteShipping: (items, address) => api.post('marketplace/printify/shipping-quote/', { items, address }),
  // Countries supported across the cart's Printify shipping profiles.
  shippingDestinations: (items) => api.post('marketplace/shipping-destinations/', { items }),
  defaultShippingDestinations: () => api.get('marketplace/shipping-destinations/'),
  // guestToken is the one-time token returned when a guest creates the order.
  checkoutOrder: (orderId, provider = 'paypal', guestToken, pendingShippingConfirmation = false) =>
    api.post('checkout/order/', {
      order_id: orderId,
      provider,
      ...(pendingShippingConfirmation ? { pending_shipping_confirmation: true } : {}),
    }, guestHeaders(guestToken)),
  // No password when the shopper is already signed in: the claim then links
  // the order to the signed-in account instead of creating a new one.
  claimOrder: (orderId, guestToken, password) =>
    api.post('marketplace/orders/claim/', {
      order_id: orderId,
      guest_token: guestToken,
      ...(password ? { password } : {}),
    }),
  listFavorites: (params) => api.get('marketplace/favorites/', { params }),
  addFavorite: (productId) => api.post('marketplace/favorites/', { product: productId }),
  removeFavorite: (favoriteId) => api.delete(`marketplace/favorites/${favoriteId}/`),
  // Published comments for one product (newest first, paginated 20/page).
  listReviews: (productId, params) => api.get('marketplace/reviews/', {
    params: { product: productId, ...(params || {}) },
  }),
  createReview: (payload) => api.post('marketplace/reviews/', payload),
  listOrders: () => api.get('marketplace/orders/'),
  // Buyer-scoped detail: strangers get a 404. A guest passes the checkout
  // token, so the page works before an account exists.
  getOrder: (orderId, guestToken) => api.get(
    `marketplace/orders/${encodeURIComponent(orderId)}/`,
    guestHeaders(guestToken),
  ),
  // Guest orders placed with the signed-in account's email but never linked.
  listUnclaimedOrders: () => api.get('marketplace/orders/unclaimed/'),
  // Public recovery for a guest who lost the link: order id + the email
  // used at checkout. The answer never reveals whether the pair matched.
  requestClaimLink: (orderId, email) => api.post(
    'marketplace/orders/request-claim-link/',
    { order_id: orderId, email },
  ),
  // Emails a fresh signed claim link to the account's own address only.
  sendClaimLink: (orderId) => api.post(
    'marketplace/orders/send-claim-link/',
    orderId != null ? { order_id: orderId } : {},
  ),
  // Opens (or reuses) the buyer↔seller message thread for this order.
  // sellerId disambiguates a cart that holds items from several shops. A
  // guest sends their token: with no account there is no thread, so the
  // backend emails the seller with the guest's address as Reply-To.
  contactSeller: (orderId, body, sellerId, guestToken) => api.post(
    `marketplace/orders/${encodeURIComponent(orderId)}/contact-seller/`,
    sellerId != null ? { body, seller_id: sellerId } : { body },
    guestHeaders(guestToken),
  ),
  // Correct the delivery address while the supplier does not have the order.
  // A guest passes their token for the same reason they can read the order.
  updateShippingAddress: (orderId, shippingAddress, guestToken) => api.post(
    `marketplace/orders/${encodeURIComponent(orderId)}/shipping-address/`,
    { shipping_address: shippingAddress },
    guestHeaders(guestToken),
  ),
  // Release an unpaid order: the units reserved at checkout return to stock
  // immediately instead of waiting for the 24h abandoned-order sweep. A guest
  // passes their token, so cancelling never requires creating an account.
  cancelOrder: (orderId, guestToken) => api.post(
    `marketplace/orders/${encodeURIComponent(orderId)}/cancel/`,
    {},
    guestHeaders(guestToken),
  ),
};

export default storeService;
