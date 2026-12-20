import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { storeService } from './storeService';
import { API_URL } from '../services/api';
import SEOHead from '../components/shared/SEOHead';
import ProductCard from './ProductCard';
import StoreTrustStrip from './StoreTrustStrip';
import { clearRecentlyViewed, loadRecentlyViewed } from './recentlyViewed';
import { prefetchProductRoute } from './prefetchProductRoute';
import {
  readCatalog, rememberCatalog, subscribeCatalogChanged,
  readCategories, rememberCategories, readTrending, rememberTrending,
} from './catalogCache';

// How often an open Store page asks whether the catalog changed. The request
// is a ~60-byte version probe (memoised 30s server-side), not the grid, so
// this interval is cheap even with many tabs open; only a moved version
// triggers the real catalogue read.
const LIVE_REFRESH_MS = 45 * 1000;

// How many products the "Trending now" shelf carries. Six keeps the shelf
// to one scroll on a phone and stops it from turning into a second grid.
const TRENDING_LIMIT = 6;
// On the home page the shelf sits between the first four products and the
// rest of the grid, so it is neither at the top nor at the bottom.
const SHELF_AFTER = 4;

// The feed behind the rail, exposed on the home page so a reader can follow
// new products without revisiting. API_URL already ends at the API root.
const FEED_URL = `${API_URL.endsWith('/') ? API_URL : `${API_URL}/`}store/feed.xml`;

const SORT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: '-created_at', label: 'Newest' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
];

const KIND_OPTIONS = [
  { value: '', label: 'All types' },
  { value: 'digital', label: 'Digital' },
  { value: 'physical', label: 'Physical' },
  { value: 'service', label: 'Services' },
  { value: 'subscription', label: 'Subscriptions' },
];

export default function StoreListPage() {
  const { categorySlug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const ordering = SORT_OPTIONS.some((o) => o.value === params.get('ordering')) ? params.get('ordering') : '';
  const kindParam = params.get('kind') || '';
  const kind = KIND_OPTIONS.some((o) => o.value === kindParam) ? kindParam : '';
  const parsedPage = Number.parseInt(params.get('page') || '1', 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const [recent, setRecent] = useState(() => loadRecentlyViewed());
  // Warm the product page chunk while the listing is on screen. Desktop
  // hover already does this, but a touch tap has no hover phase; without
  // the warm-up the click would still wait for the lazy chunk download.
  useEffect(() => {
    prefetchProductRoute();
  }, []);
  useEffect(() => {
    const refresh = () => setRecent(loadRecentlyViewed());
    window.addEventListener('storage', refresh);
    window.addEventListener('store-recently-viewed-changed', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('store-recently-viewed-changed', refresh);
    };
  }, []);

  // One category fetch powers both the nav and the category-page lookup.
  // The last snapshot paints immediately on a return visit; the request
  // still runs to refresh it. null means "still loading"; [] means the
  // request finished empty/failed.
  const [categories, setCategories] = useState(() => readCategories());
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    storeService.listCategories(controller.signal)
      .then(({ data }) => {
        const rows = Array.isArray(data) ? data : data?.results || [];
        rememberCategories(rows);
        if (!cancelled) {
          setCategories(rows);
        }
      })
      .catch(() => {
        if (!cancelled) setCategories((prev) => prev ?? []);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const categoryList = categories || [];
  // Only categories holding at least one live product get a door. An empty
  // row ("R" is a junk slug in the live data; "Template" is shadowed by
  // "Templates") used to open a page that says "No products found" — a dead
  // end dressed as navigation. The category currently open stays visible even
  // at 0 so the active filter is never invisible, and an older backend
  // without ``product_count`` keeps showing everything.
  const navCategories = categoryList.filter(
    (c) => c.product_count == null || c.product_count > 0 || c.slug === categorySlug,
  );
  const categoryHit = categorySlug
    ? categoryList.find((c) => c.slug === categorySlug)
    : null;
  const catStatus = !categorySlug
    ? 'none'
    : categories === null
      ? 'loading'
      : categoryHit ? 'found' : 'missing';
  const catId = categoryHit ? categoryHit.id : null;
  const categoryName = categoryHit?.name
    || (categorySlug ? categorySlug.replace(/-/g, ' ') : '');

  // Products are keyed by their inputs so a stale result is never shown.
  const [retryTick, setRetryTick] = useState(0);
  // Set only when the cheap version probe says the catalog MOVED (see below).
  // It ends up in the refetch's query, so the browser's own short-lived
  // catalog entry can never answer a post-publish refresh with the old rows.
  const [liveVersion, setLiveVersion] = useState('');
  const versionRef = useRef(null);
  const requestKey = `${q}|${catStatus}|${catId ?? ''}|${kind}|${ordering}|${page}|${retryTick}|${liveVersion}`;
  // Snapshot key: the same query must hit the same cache entry across a
  // retry, so retryTick stays out of it.
  const catalogKey = `${categorySlug}|${q}|${catId ?? ''}|${kind}|${ordering}|${page}`;
  const [products, setProducts] = useState({ key: '', status: 'loading', items: [], count: null, hasNext: false });

  // Live catalogue, in two deliberately separate questions:
  //
  //   1. "Did the catalog change?" — the slow poll asks ONLY this, through a
  //      ~60-byte endpoint the server memoises for 30s. Refetching the grid on
  //      a timer was the shop's largest needless read: a full page of
  //      serialized products, per open tab, 80 times an hour.
  //   2. "Show me the new rows" — only a moved version triggers the real
  //      fetch, and the version rides along in the query (``_v``) so it cannot
  //      be answered from the browser's short-lived catalog cache.
  //
  // User gestures (returning to the tab, another tab announcing a publish)
  // still refetch outright: those are the moments a shopper is looking for
  // something new. ``refreshTick`` stays out of ``requestKey`` so a refresh
  // never swaps the grid back to skeletons.
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const probe = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      storeService.catalogVersion()
        .then(({ data }) => {
          const next = String(data?.version || '');
          if (cancelled || !next) {
            return;
          }
          if (versionRef.current === null) {
            versionRef.current = next;  // baseline: mounting is not a change
            return;
          }
          if (next !== versionRef.current) {
            versionRef.current = next;
            setLiveVersion(next);
          }
        })
        .catch(() => {
          // The grid's own request already reports a real outage; a failed
          // probe just means "keep what you have" and must not disturb it.
        });
    };
    probe();
    const timer = setInterval(probe, LIVE_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const visible = () => typeof document === 'undefined'
      || document.visibilityState !== 'hidden';
    const refresh = () => {
      if (visible()) {
        setRefreshTick((tick) => tick + 1);
      }
    };
    const onVisibility = () => {
      if (visible()) {
        refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    const unsubscribe = subscribeCatalogChanged(refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      unsubscribe();
    };
  }, []);

  // "Trending now" answers what shoppers want right now, which only the
  // unfiltered home page asks. A category, a search, a type/sort choice or
  // page 2 already answers a different question, so the shelf stays off
  // those views. It follows the same live refresh as the grid: a product
  // published while the shopper is looking at the Store appears too.
  const onHome = !categorySlug && !q && !kind && !ordering && page === 1;
  const [trending, setTrending] = useState(() => readTrending() || []);
  useEffect(() => {
    if (!onHome) {
      return undefined;
    }
    let cancelled = false;
    // The ranked feed is the source. If the backend has not shipped the
    // endpoint yet, fall back to newest products so the shelf still works.
    storeService.listTrending(TRENDING_LIMIT)
      .catch(() => storeService.listNewArrivals(TRENDING_LIMIT))
      .then(({ data }) => {
        const items = (Array.isArray(data) ? data : data?.results || [])
          .slice(0, TRENDING_LIMIT);
        rememberTrending(items);
        if (!cancelled) {
          setTrending(items);
        }
      })
      .catch(() => {
        // The shelf is a bonus on top of the grid: a failed fetch keeps the
        // last snapshot (or an empty shelf) instead of turning the home page
        // into an error state.
      });
    return () => {
      cancelled = true;
    };
  }, [onHome, refreshTick]);

  useEffect(() => {
    // Only a /store/categories/<slug> URL actually needs the category id.
    // Waiting for the category list before asking for products put a second
    // round-trip in front of the main listing, which doubled the time to
    // first product whenever the API was slow.
    if (categorySlug && (catStatus === 'loading' || catStatus === 'missing')) {
      return undefined;
    }
    let cancelled = false;
    // Paint the last snapshot for this query immediately, then revalidate.
    // Coming back from a product or re-applying a filter therefore shows the
    // products at once instead of the skeleton grid again.
    const cached = readCatalog(catalogKey);
    if (cached) {
      // Hydrating from cache on mount is the point of the snapshot; it
      // replaces a skeleton with real rows in the same commit.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProducts({
        key: requestKey,
        status: cached.items.length ? 'ready' : 'empty',
        items: cached.items,
        count: cached.count,
        hasNext: cached.hasNext,
      });
    }
    const query = {};
    if (q) {
      query.q = q;
    }
    if (catStatus === 'found') {
      query.category_id = catId;
    }
    if (kind) {
      query.kind = kind;
    }
    if (ordering) {
      query.ordering = ordering;
    }
    if (page > 1) {
      query.page = page;
    }
    if (liveVersion) {
      // A post-publish refetch must not be answered by a 15s-old browser
      // entry: the version names this exact catalog state.
      query._v = liveVersion;
    }
    storeService
      .listProducts(Object.keys(query).length ? query : undefined)
      .then(({ data }) => {
        if (cancelled) {
          return;
        }
        const items = Array.isArray(data) ? data : data?.results || [];
        const snapshot = {
          items,
          count: typeof data?.count === 'number' ? data.count : null,
          hasNext: Boolean(data?.next),
        };
        rememberCatalog(catalogKey, snapshot);
        setProducts({
          key: requestKey,
          status: items.length ? 'ready' : 'empty',
          ...snapshot,
        });
      })
      .catch(() => {
        if (!cancelled) {
          // A transient failure must not replace products we can already
          // show from the snapshot; the retry button still re-fetches.
          if (cached) {
            return;
          }
          setProducts({ key: requestKey, status: 'error', items: [], count: null, hasNext: false });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    q, categorySlug, catStatus, catId, kind, ordering, page,
    retryTick, refreshTick, liveVersion, requestKey, catalogKey,
  ]);

  const updateParams = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([key, value]) => {
      if (value === '' || value == null) {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
    });
    setParams(next);
  };

  if (catStatus === 'missing') {
    return (
      <section className="store-state">
        <SEOHead title="Category not found" description="This category does not exist." noindex />
        <h1 className="store-title">Category not found</h1>
        <p><Link to="/store">Back to the Store</Link></p>
      </section>
    );
  }

  const categoryHeading = categorySlug && catStatus === 'found'
    ? categoryName
    : '';
  const heading = q
    ? (categoryHeading ? `Results for "${q}" in ${categoryHeading}` : `Results for "${q}"`)
    : categoryHeading || 'Atelnyo Store - Print-on-Demand Goods from Creators';

  const current = products.key === requestKey ? products : { status: 'loading', items: [], count: null, hasNext: false };

  const trendingShelf = onHome && trending.length > 0 ? (
    <section className="store-new" aria-labelledby="store-trending-title">
      <div className="store-new__head">
        <h2 id="store-trending-title">Trending now</h2>
        <a className="store-new__feed" href={FEED_URL} type="application/rss+xml">
          RSS feed
        </a>
      </div>
      <ul className="store-new__rail">
        {trending.slice(0, TRENDING_LIMIT).map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </ul>
    </section>
  ) : null;
  const splitGrid = Boolean(trendingShelf) && current.status === 'ready'
    && current.items.length > SHELF_AFTER;

  const seoTitle = categorySlug && catStatus === 'found'
    ? `${categoryName.replace(/\b\w/g, l => l.toUpperCase())} | Atelnyo Store`
    : q
    ? `Search: ${q} | Atelnyo Store`
    : 'Atelnyo Store - Print-on-Demand T-Shirts, Hoodies, Mugs & Wall Art';

  const seoDesc = categorySlug && catStatus === 'found'
    ? `Shop ${categoryName} from creators on the Atelnyo Store — print-on-demand apparel, home goods and wall art, printed and shipped worldwide.`
    : q
    ? `Search results for "${q}" on the Atelnyo Store. Print-on-demand goods from creators, shipped worldwide.`
    : 'Shop the Atelnyo Store for print-on-demand T-shirts, hoodies, mugs, posters and wall art, printed and shipped worldwide.';

  return (
    <section className="store-listing" aria-labelledby="store-listing-title">
      <SEOHead
        title={seoTitle}
        description={seoDesc}
        url={categorySlug ? `/store/categories/${categorySlug}` : q ? '/store/search' : '/store'}
        image="https://atelnyo.site/icon-store.png"
        noindex={Boolean(q) || Boolean(kind)}
      />
      <h1 id="store-listing-title" className={categorySlug || q ? 'store-title' : 'store-listing__title'}>
        {heading}
      </h1>

      {navCategories.length > 0 && (
        <nav className="store-categories" aria-label="Categories">
          <Link to="/store" className={!categorySlug ? 'is-active' : ''} aria-current={!categorySlug ? 'page' : undefined}>
            All
          </Link>
          {navCategories.map((c) => (
            <Link
              key={c.id}
              to={`/store/categories/${encodeURIComponent(c.slug)}`}
              className={c.slug === categorySlug ? 'is-active' : ''}
              aria-current={c.slug === categorySlug ? 'page' : undefined}
            >
              {c.name || c.slug}
              {typeof c.product_count === 'number' && c.product_count > 0 && (
                <span className="store-categories__count" aria-hidden="true">
                  {c.product_count}
                </span>
              )}
            </Link>
          ))}
        </nav>
      )}

      <div className="store-toolbar">
        <form
          className="store-toolbar__search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get('q');
            updateParams({ q: String(value || '').trim(), page: '' });
          }}
        >
          <label className="store-sr-only" htmlFor="store-search">Search products</label>
          <input
            key={q}
            id="store-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search products"
            autoComplete="off"
          />
          <button type="submit" className="store-btn">Search</button>
          {q && (
            <button
              type="button"
              className="store-btn store-btn--ghost"
              onClick={() => updateParams({ q: '', page: '' })}
            >
              Clear
            </button>
          )}
        </form>
        {current.count != null && (
          <p className="store-toolbar__count" aria-live="polite">{current.count} products</p>
        )}
        <label className="store-toolbar__kind">
          <span>Type</span>
          <select value={kind} onChange={(e) => updateParams({ kind: e.target.value, page: '' })}>
            {KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className="store-toolbar__sort">
          <span>Sort by</span>
          <select value={ordering} onChange={(e) => updateParams({ ordering: e.target.value, page: '' })}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
      </div>

      {!categorySlug && !q && page === 1 && recent.length > 0 && (
        <section className="store-recent" aria-labelledby="store-recent-title">
          <div className="store-recent__head">
            <h2 id="store-recent-title">Recently viewed</h2>
            <button
              type="button"
              className="store-recent__clear"
              onClick={() => { clearRecentlyViewed(); setRecent([]); }}
            >
              Clear
            </button>
          </div>
          <ul className="store-recent__rail">
            {recent.slice(0, 4).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ul>
        </section>
      )}

      {current.status === 'loading' && (
        <ul className="store-skeleton-grid" aria-label="Loading products" role="status">
          {Array.from({ length: 8 }).map((_, idx) => (
            <li key={idx} className="store-skeleton-card" aria-hidden="true">
              <div className="store-skeleton-card__media" />
              <div className="store-skeleton-card__body">
                <div className="store-skeleton-card__line store-skeleton-card__line--category" />
                <div className="store-skeleton-card__line store-skeleton-card__line--title" />
                <div className="store-skeleton-card__line store-skeleton-card__line--price" />
              </div>
            </li>
          ))}
        </ul>
      )}
      {current.status === 'error' && (
        <div className="store-state store-state--error">
          <p role="alert">Products could not be loaded. Please try again later.</p>
          <button type="button" className="store-btn store-btn--ghost" onClick={() => setRetryTick((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {current.status === 'empty' && (
        <div className="store-state" role="status">
          <p>No products found.</p>
          {(q || kind || categorySlug) && (
            <div className="store-state__actions">
              {q && (
                <button type="button" className="store-btn store-btn--ghost" onClick={() => updateParams({ q: '', page: '' })}>
                  Clear search
                </button>
              )}
              {kind && (
                <button type="button" className="store-btn store-btn--ghost" onClick={() => updateParams({ kind: '', page: '' })}>
                  Clear type filter
                </button>
              )}
              {!q && categorySlug && <Link to="/store" className="store-btn store-btn--ghost">Browse all products</Link>}
            </div>
          )}
        </div>
      )}

      {current.status === 'ready' && splitGrid && (
        <>
          <ul className="store-grid">
            {current.items.slice(0, SHELF_AFTER).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ul>
          {trendingShelf}
          <ul className="store-grid">
            {current.items.slice(SHELF_AFTER).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ul>
        </>
      )}

      {current.status === 'ready' && !splitGrid && (
        <ul className="store-grid">
          {current.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </ul>
      )}

      {current.status === 'ready' && (page > 1 || current.hasNext) && (
        <nav className="store-pager" aria-label="Pagination">
          <button type="button" className="store-btn store-btn--ghost" disabled={page <= 1} onClick={() => updateParams({ page: page - 1 === 1 ? '' : page - 1 })}>
            Previous
          </button>
          <span>Page {page}</span>
          <button type="button" className="store-btn store-btn--ghost" disabled={!current.hasNext} onClick={() => updateParams({ page: page + 1 })}>
            Next
          </button>
        </nav>
      )}

      {!splitGrid && trendingShelf}

      {onHome && <StoreTrustStrip />}
    </section>
  );
}
