import React, { useEffect, useRef, useState } from 'react';
import { platformModeState, subscribeToPlatformMode } from '../services/platformMode';
import { Link, Outlet, useNavigate, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { cartCount, loadCart, setCartOwner } from './cart';
import { useAuthStore } from './useAuthStore';
import { storeService } from './storeService';
import { prefetchStoreRoutes } from './prefetchStoreRoutes';
import './store.css';

export default function StoreLayout() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') || '');
  const [count, setCount] = useState(() => cartCount(loadCart()));
  const [menuOpen, setMenuOpen] = useState(false);
  // Orders waiting for payment: the one thing on the account door worth a
  // number, because the shopper already reserved the items. Refreshed on
  // navigation so paying (or cancelling) in the cart clears it.
  const [unpaidCount, setUnpaidCount] = useState(0);
  const navRef = useRef(null);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  // Follow the Store-only switch while the page is open so the header and
  // footer links never point at a closed platform route.
  const [mode, setMode] = useState(() => platformModeState());
  useEffect(() => subscribeToPlatformMode(setMode), []);
  const storeOnly = mode.mode === 'store_only';

  // Close the mobile menu on a click outside it or on Escape.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (e) => {
      if (navRef.current && !navRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Warm the other Store page chunks once the first screen is idle, so
  // Cart / Account / About open without waiting for a JS download.
  useEffect(() => {
    prefetchStoreRoutes();
  }, []);

  useEffect(() => {
    const refresh = () => setCount(cartCount(loadCart()));
    window.addEventListener('storage', refresh);
    window.addEventListener('store-cart-changed', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('store-cart-changed', refresh);
    };
  }, []);

  // The cart follows the signed-in account: signing in carries the guest
  // lines over, signing out returns to the (now empty) guest cart, so a
  // shared browser never shows one account's items to the next person.
  useEffect(() => {
    if (setCartOwner(user?.id ?? null)) {
      setCount(cartCount(loadCart()));
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUnpaidCount(0);
      return undefined;
    }
    let cancelled = false;
    // Refresh on sign-in, tab focus and an explicit order-changed event —
    // NOT on every route change. The old dependency on location.pathname
    // fired a full orders request on every Store navigation (listing →
    // product → cart), which competed with the page's own data for ~1s.
    const load = () => {
      storeService
        .listOrders()
        .then((res) => {
          if (cancelled) {
            return;
          }
          const data = res?.data ?? res;
          const rows = Array.isArray(data) ? data : (data?.results || []);
          setUnpaidCount(rows.filter((order) => order?.status === 'pending').length);
        })
        .catch(() => {
          // A badge is a hint, never an error surface in the header.
        });
    };
    const onVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        load();
      }
    };
    load();
    window.addEventListener('store-orders-changed', load);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener('store-orders-changed', load);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user]);

  const onSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/store/search?q=${encodeURIComponent(q)}` : '/store/search');
  };

  const onSignOut = async () => {
    setMenuOpen(false);
    await logout();
    navigate('/store', { replace: true });
  };

  return (
    <div className="store-root">
      <Helmet>
        <link rel="icon" type="image/png" sizes="192x192" href="/icon-store.png" />
        <link rel="shortcut icon" type="image/png" href="/icon-store.png" />
        <link rel="apple-touch-icon" href="/icon-store.png" />
      </Helmet>
      <header className="store-header">
        <Link to="/store" className="store-header__brand" aria-label="Atelnyo Store - Home">
          <span style={{ fontWeight: 800, letterSpacing: '0.02em' }}>ATELNYO</span>
          <span style={{ marginLeft: '6px', fontWeight: 600, opacity: 0.9 }}>STORE</span>
        </Link>
        <form className="store-header__search" role="search" onSubmit={onSearch}>
          <label className="store-sr-only" htmlFor="store-search-input">Search products</label>
          <span className="store-header__search-icon" aria-hidden="true">⌕</span>
          <input
            id="store-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search products"
          />
        </form>
        <nav className="store-header__nav" aria-label="Store" ref={navRef}>
          <button
            type="button"
            className="store-btn store-btn--ghost store-header__toggle"
            aria-expanded={menuOpen}
            aria-controls="store-menu"
            onClick={() => setMenuOpen((o) => !o)}
          >
            Menu
          </button>
          <ul id="store-menu" className={`store-header__menu${menuOpen ? ' is-open' : ''}`}>
            <li><Link to="/store" onClick={() => setMenuOpen(false)}>All products</Link></li>
            <li><Link to="/store/favorites" onClick={() => setMenuOpen(false)}>Favorites</Link></li>
            {user && (
              <li>
                <Link
                  to="/account"
                  onClick={() => setMenuOpen(false)}
                  aria-label={unpaidCount > 0 ? `My orders, ${unpaidCount} unpaid` : undefined}
                >
                  My orders
                  {unpaidCount > 0 && (
                    <span className="store-badge" aria-hidden="true">{unpaidCount}</span>
                  )}
                </Link>
              </li>
            )}
            {/* Store-only mode: "/" redirects here, so "Back to Atelnyo"
                would be a dead loop. Staff get the panel they need to turn
                the switch back off; everyone else gets the status page.
                The panel link goes to SHEETS.ADMIN_DASHBOARD: the bare
                /sheet/admin matches no route, so it fell through to
                CatchAllRoute → /404 → back to /store and looked dead. */}
            {storeOnly ? (
              (user?.is_staff || user?.is_superuser) ? (
                // Staff land in the Store-only workspace: products (Studio,
                // scoped to Products) and the switch that reopens the
                // platform. The full dashboard is mostly dead in this mode,
                // so offering it as the first door would look broken.
                <li><Link to="/store/manage" onClick={() => setMenuOpen(false)}>Manage store</Link></li>
              ) : (
                <li><Link to="/global" onClick={() => setMenuOpen(false)}>Platform status</Link></li>
              )
            ) : (
              <li><Link to="/" onClick={() => setMenuOpen(false)}>Back to Atelnyo</Link></li>
            )}
            {/* Desktop already shows these as header actions (the account
                icon and the "Sign out" pill), so the duplicate links are
                hidden at >=641px and kept for the mobile menu. */}
            <li className="store-header__nav-account">
              <Link
                to={user ? '/account' : '/store/login'}
                onClick={() => setMenuOpen(false)}
                aria-label={user && unpaidCount > 0 ? `Account, ${unpaidCount} unpaid` : undefined}
              >
                {user ? 'Account' : 'Sign in'}
                {user && unpaidCount > 0 && (
                  <span className="store-badge" aria-hidden="true">{unpaidCount}</span>
                )}
              </Link>
            </li>
            {user && (
              <li className="store-header__nav-signout">
                <button type="button" onClick={onSignOut}>Sign out</button>
              </li>
            )}
          </ul>
        </nav>
        <div className="store-header__actions">
          {user && (
            <button
              type="button"
              className="store-header__signout"
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              <span className="store-header__signout-label">Sign out</span>
            </button>
          )}
          <span className="store-header__account-wrap">
            <Link
              to={user ? '/account' : '/store/login'}
              className="store-header__account"
              aria-label={user
                ? (unpaidCount > 0 ? `Account, ${unpaidCount} unpaid ${unpaidCount === 1 ? 'order' : 'orders'}` : 'Account')
                : 'Sign in'}
              title={user
                ? (unpaidCount > 0 ? `${unpaidCount} unpaid ${unpaidCount === 1 ? 'order' : 'orders'}` : 'Account')
                : 'Sign in'}
            >
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>
            </Link>
            {user && unpaidCount > 0 && (
              <span className="store-badge" aria-hidden="true">{unpaidCount}</span>
            )}
          </span>
          <Link to="/store/cart" className="store-header__cart" aria-label={`Cart, ${count} items`}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6" /></svg>
            <span className="store-badge">{count}</span>
          </Link>
        </div>
      </header>
      <main className="store-main">
        <Outlet />
      </main>
      <footer className="store-footer">
        <nav aria-label="Store footer">
          <Link to="/store">All products</Link>
          <Link to="/store/about">About the Store</Link>
          <Link to="/store/faq">FAQ</Link>
          <Link to="/store/shipping-returns">Shipping &amp; returns</Link>
          <Link to="/store/cart">Cart</Link>
          <Link to="/store/favorites">Favorites</Link>
          {/* Store-only: "/" redirects back to /store, so "Back to Atelnyo"
              would be a dead loop here (the header already handles this).
              Point at the announcement page instead. */}
          {storeOnly ? (
            <>
              <Link to="/global">Platform status</Link>
              <a
                href="https://global.atelnyo.site/en/articles/shopping-at-atelnyo-store/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Buyer guide
              </a>
              <a
                href="https://global.atelnyo.site/en/articles/selling-on-atelnyo-store/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Seller guide
              </a>
            </>
          ) : (
            <Link to="/">Back to Atelnyo</Link>
          )}
          <Link to="/contact">Contact</Link>
          <Link to="/legal/terms-of-service">Terms</Link>
          <Link to="/legal/privacy-policy">Privacy</Link>
          <Link to={user ? '/account' : '/store/login'}>{user ? 'Account' : 'Sign in'}</Link>
        </nav>
        <p>© {new Date().getFullYear()} Atelnyo Store</p>
      </footer>
    </div>
  );
}

export function StoreNotFound() {
  return (
    <section className="store-state">
      <h1 className="store-title">Page not found</h1>
      <p><Link to="/store">Back to the Store</Link></p>
    </section>
  );
}
