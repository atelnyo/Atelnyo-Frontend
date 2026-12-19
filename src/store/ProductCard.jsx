import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { addToCart, loadCart, saveCart } from './cart';
import { storeService } from './storeService';
import { useAuthStore } from './useAuthStore';
import { prefetchProduct } from './productCache';
import { prefetchProductRoute } from './prefetchProductRoute';
import { consumePendingFavorite, rememberPendingFavorite } from './pendingFavorite';

const NEW_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const money = (value, currency = 'USD') => {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return '';
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
};

const isNew = (createdAt) => {
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && Date.now() - t <= NEW_WINDOW_MS;
};

const Stars = ({ rating }) => {
  const filled = Math.round(Number(rating) || 0);
  return (
    <span className="store-card__stars" aria-label={`Rated ${filled} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (i <= filled ? '★' : '☆')).join('')}
    </span>
  );
};

// One card for every Store listing. Only renders fields the product actually has.
// ``savedId`` is for pages that already know the favorite row (the Favorites
// page): it skips the per-card lookup and keeps the heart in sync. The
// optional ``onFavoriteChange`` lets those pages drop a card on removal.
export default function ProductCard({ product: p, savedId, onFavoriteChange }) {
  const href = `/store/products/${encodeURIComponent(p.slug || p.id)}`;
  const currency = p.currency || 'USD';
  const price = Number(p.price);
  const compareAt = Number(p.compare_at_price);
  const hasSale = Number.isFinite(compareAt) && compareAt > price;
  const reviews = Number(p.review_count) || 0;
  const hasVariants = Array.isArray(p.variants) && p.variants.length > 0;
  const outOfStock = p.stock === 0;
  const newBadge = isNew(p.created_at);
  // Show the real discount, not just a struck-through price: the saving is
  // what the shopper compares across cards.
  const salePercent = hasSale && price > 0
    ? Math.max(1, Math.round((1 - price / compareAt) * 100))
    : 0;
  const stockLeft = Number(p.stock);
  const lowStock = Number.isFinite(stockLeft) && stockLeft > 0 && stockLeft <= 5;
  const variantCount = Array.isArray(p.variants) ? p.variants.length : 0;
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [favoriteId, setFavoriteId] = useState(savedId ?? null);
  const [favBusy, setFavBusy] = useState(false);
  const images = [p.image_url, ...(Array.isArray(p.gallery) ? p.gallery : [])].filter(Boolean);
  // Hover/focus/touch = intent to open: warm the lazy chunk, the API
  // response and the cover image while the shopper is still deciding. The
  // click then renders from history state/cache instead of waiting on the
  // network or decoding the image from scratch.
  const warmProduct = () => {
    prefetchProductRoute();
    prefetchProduct(p.slug || p.id);
    if (p.image_url && typeof window !== 'undefined' && typeof window.Image === 'function') {
      const img = new window.Image();
      img.src = p.image_url;
    }
  };
  const [imgIdx, setImgIdx] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [spun, setSpun] = useState(false);
  const cardRef = useRef(null);
  const [visible, setVisible] = useState(false);

  // Track whether the card is actually on screen, so rotation only runs when a visitor can see it.
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Auto-rotate the gallery twice like an ad strip, then stop on the first image.
  useEffect(() => {
    if (!visible || hovered || spun || imgError || images.length < 2) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    let ticks = 0;
    const max = images.length * 2;
    const timer = setInterval(() => {
      ticks += 1;
      setImgIdx((i) => (i + 1) % images.length);
      if (ticks >= max) {
        clearInterval(timer);
        setSpun(true);
      }
    }, 800);
    return () => clearInterval(timer);
  }, [visible, hovered, spun, imgError, images.length]);

  useEffect(() => {
    setImgIdx(0);
    setImgError(false);
    setSpun(false);
  }, [p.id]);

  // Hovering across the image moves through the gallery, like a product strip.
  const onMediaMove = (e) => {
    if (images.length < 2) return;
    const r = e.currentTarget.getBoundingClientRect();
    const pos = Math.floor(((e.clientX - r.left) / r.width) * images.length);
    setImgIdx(Math.min(images.length - 1, Math.max(0, pos)));
  };
  const onMediaEnter = () => setHovered(true);
  const onMediaLeave = () => {
    setHovered(false);
    setImgIdx(0);
  };

  const addOne = () => {
    const items = addToCart(loadCart(), { productId: p.id, quantity: 1 });
    saveCart(items);
    window.dispatchEvent(new Event('store-cart-changed'));
  };

  const onQuickAdd = (e) => {
    e.preventDefault();
    addOne();
  };

  useEffect(() => {
    if (savedId !== undefined) return undefined;
    if (!user || !p.id) return undefined;
    let cancelled = false;
    // A heart clicked while signed out queued this product on the way to the
    // login page; finish that save instead of asking for a second click.
    const pending = consumePendingFavorite(p.id);
    const load = pending
      ? storeService.addFavorite(p.id).then(({ data }) => data?.id ?? null)
      : storeService
        .listFavorites({ product: p.id })
        .then(({ data }) => {
          const rows = Array.isArray(data) ? data : data?.results || [];
          return rows[0]?.id ?? null;
        });
    load
      .then((id) => {
        if (!cancelled) setFavoriteId(id ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, p.id, savedId]);

  const onToggleFavorite = async (e) => {
    e.preventDefault();
    if (!user) {
      rememberPendingFavorite(p.id);
      navigate(`/store/login?next=${encodeURIComponent(href)}`);
      return;
    }
    setFavBusy(true);
    try {
      if (favoriteId) {
        await storeService.removeFavorite(favoriteId);
        setFavoriteId(null);
        onFavoriteChange?.(false);
      } else {
        const { data } = await storeService.addFavorite(p.id);
        setFavoriteId(data?.id ?? null);
        onFavoriteChange?.(true);
      }
    } catch {
      // Leave the saved state unchanged; the user can retry.
    } finally {
      setFavBusy(false);
    }
  };

  // Saved state belongs to the signed-in visitor: after sign-out the heart
  // must not keep claiming a favorite from the previous session.
  const isSaved = Boolean(user) && Boolean(favoriteId);

  const onBuyNow = (e) => {
    e.preventDefault();
    addOne();
    navigate('/store/cart');
  };

  return (
    <li className="store-card" ref={cardRef}>
      <Link
        to={href}
        state={{ storeProduct: p }}
        className="store-card__link"
        aria-label={p.title ? `View ${p.title}` : 'View product'}
        onMouseEnter={warmProduct}
        onFocus={warmProduct}
        onTouchStart={warmProduct}
        onPointerDown={warmProduct}
      >
        <div className="store-card__media" onMouseEnter={onMediaEnter} onMouseMove={onMediaMove} onMouseLeave={onMediaLeave}>
          {images.length > 0 && !imgError ? (
            images.map((src, i) => (
              <img
                key={src}
                className={`store-card__img${i === imgIdx ? ' is-active' : ''}`}
                src={src}
                alt={i === 0 ? p.title || '' : ''}
                loading="lazy"
                decoding="async"
                onError={i === 0 ? () => setImgError(true) : undefined}
              />
            ))
          ) : (
            <div className="store-card__img store-card__img--empty is-active" aria-hidden="true" />
          )}
          {images.length > 1 && !imgError && (
            <span className="store-card__dots" aria-hidden="true">
              {images.map((src, i) => (
                <span key={src} className={`store-card__dot${i === imgIdx ? ' is-active' : ''}`} />
              ))}
            </span>
          )}
          {newBadge && <span className="store-card__badge">NEW</span>}
          {outOfStock && <span className="store-card__badge store-card__badge--muted">Out of stock</span>}
          {salePercent > 0 && (
            <span className="store-card__badge store-card__badge--sale">
              -{salePercent}%
            </span>
          )}
        </div>
        {p.category && <p className="store-card__category">{p.category}</p>}
        <h2 className="store-card__title">{p.title}</h2>
        <p className="store-card__rating">
          {reviews > 0 ? (
            <>
              <Stars rating={p.avg_rating} /> <span>({reviews} {reviews === 1 ? 'review' : 'reviews'})</span>
            </>
          ) : (
            <span>(0 reviews)</span>
          )}
        </p>
        <p className="store-card__price">
          <span className="store-card__price-now">{money(p.price, currency)}</span>
          {hasSale && <s className="store-card__price-was">{money(p.compare_at_price, currency)}</s>}
        </p>
        {/* One status line per card: how many options a variant product
            offers, or how close the last units are to running out. */}
        {(variantCount > 0 || lowStock) && (
          <p className={`store-card__status${lowStock && variantCount === 0 ? ' store-card__status--low' : ''}`}>
            {variantCount > 0
              ? `${variantCount} ${variantCount === 1 ? 'option' : 'options'} available`
              : `Only ${stockLeft} left`}
          </p>
        )}
      </Link>
      {/* Sibling of the link (anchors cannot nest): the seller's storefront
          is reachable from the grid without opening the product first. */}
      {p.seller_username && (
        <Link
          className="store-card__seller"
          to={`/store/sellers/${encodeURIComponent(p.seller_username)}`}
        >
          by @{p.seller_username}
        </Link>
      )}
      {/* Sibling of the link (not a nested button inside an anchor): a
          favorite click must never navigate to the product page. */}
      <button
        type="button"
        className={`store-card__fav${isSaved ? ' is-saved' : ''}`}
        aria-pressed={isSaved}
        aria-label={isSaved ? 'Remove from favorites' : 'Save to favorites'}
        title={isSaved ? 'Remove from favorites' : 'Save to favorites'}
        onClick={onToggleFavorite}
        disabled={favBusy}
      >
        {isSaved ? '♥' : '♡'}
      </button>
      {hasVariants ? (
        <Link
          to={href}
          state={{ storeProduct: p }}
          className="store-card__add"
          onMouseEnter={warmProduct}
          onFocus={warmProduct}
          onTouchStart={warmProduct}
          onPointerDown={warmProduct}
        >
          Choose options
        </Link>
      ) : (
        <div className="store-card__actions">
          <button
            type="button"
            className="store-card__add"
            onClick={onQuickAdd}
            disabled={outOfStock}
          >
            {outOfStock ? 'Unavailable' : 'Add to cart'}
          </button>
          {!outOfStock && (
            <button type="button" className="store-card__add store-card__add--buy" onClick={onBuyNow}>
              Buy now
            </button>
          )}
        </div>
      )}
    </li>
  );
}
