import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { storeService } from './storeService';
import { useAuthStore } from './useAuthStore';
import ProductCard from './ProductCard';

export default function StoreFavoritesPage() {
  const user = useAuthStore((s) => s.user);
  const [state, setState] = useState({ status: 'loading', items: [] });

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    storeService
      .listFavorites()
      .then(({ data }) => {
        if (cancelled) return;
        const rows = Array.isArray(data) ? data : data?.results || [];
        setState({ status: rows.length ? 'ready' : 'empty', items: rows });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error', items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // The card's own heart un-saves the row; this drops it from the page so the
  // list never shows a product the shopper just removed.
  const dropFavorite = (favoriteId) => {
    setState((prev) => {
      const items = prev.items.filter((row) => row.id !== favoriteId);
      return { status: items.length ? 'ready' : 'empty', items };
    });
  };

  if (!user) {
    return (
      <section className="store-state">
        <h1 className="store-title">Favorites</h1>
        <p><Link to="/store/login?next=/store/favorites">Sign in</Link> to see your saved products.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="store-favorites-title">
      <h1 id="store-favorites-title" className="store-title">Favorites</h1>
      {state.status === 'loading' && (
        <>
          <p className="store-sr-only" role="status">Loading favorites…</p>
          <ul className="store-favorites--skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((row) => (
              <li key={row}>
                <span className="store-skeleton-bar" />
                <span className="store-skeleton-line" />
              </li>
            ))}
          </ul>
        </>
      )}
      {state.status === 'error' && (
        <p className="store-state store-state--error" role="alert">Favorites could not be loaded.</p>
      )}
      {state.status === 'empty' && <p className="store-state">You have no saved products yet.</p>}
      {state.status === 'ready' && (
        <ul className="store-grid">
          {state.items.map((favorite) => (
            favorite.product_detail ? (
              <ProductCard
                key={favorite.id}
                product={favorite.product_detail}
                savedId={favorite.id}
                onFavoriteChange={(saved) => {
                  if (!saved) dropFavorite(favorite.id);
                }}
              />
            ) : (
              // Fallback for an older API that does not embed the product.
              <li key={favorite.id}>
                <Link to={`/store/products/${encodeURIComponent(favorite.product_slug || favorite.product)}`}>
                  {favorite.product_title || favorite.product_slug || `Product #${favorite.product}`}
                </Link>
              </li>
            )
          ))}
        </ul>
      )}
    </section>
  );
}
