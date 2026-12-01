import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { storeService } from './storeService';
import { useAuthStore } from './useAuthStore';
import { storeOrderStatus } from '../components/business/storeOrderStatus';
import { formatDate, money } from './storeFormat';
import { storeOrderPath } from './routing';

// Provider-confirmed orders: the buyer owns the items and downloads unlock.
const PAID_STATUSES = new Set(['paid', 'fulfilled', 'completed']);
const ORDER_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'paid', label: 'Paid' },
  { value: 'unpaid', label: 'Unpaid' },
];

export default function StoreAccountPage() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  // null = still loading, [] = loaded and empty.
  const [orders, setOrders] = useState(null);
  const [ordersError, setOrdersError] = useState(false);
  // 'all' | 'paid' | 'unpaid' — paid/unpaid answers the one question the
  // list is opened for: "what did I actually pay for?".
  const [orderFilter, setOrderFilter] = useState('all');
  const [reloadTick, setReloadTick] = useState(0);
  // A guest purchase made before this account existed leaves the order
  // unowned. The backend lists it by the account's own email; recovering it
  // still needs the mailed token, so nothing is auto-linked.
  const [unclaimed, setUnclaimed] = useState(0);
  const [recoverState, setRecoverState] = useState('idle');

  useEffect(() => {
    if (!user) {
      return undefined;
    }
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrders(null);
    setOrdersError(false);
    storeService.listOrders()
      .then((res) => {
        if (cancelled) {
          return;
        }
        const data = res?.data ?? res;
        const rows = Array.isArray(data) ? data : (data?.results || []);
        setOrders(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setOrders([]);
        setOrdersError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, reloadTick]);

  useEffect(() => {
    if (!user?.email) {
      setUnclaimed(0);
      return undefined;
    }
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnclaimed(0);
    storeService.listUnclaimedOrders()
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setUnclaimed(Number(data?.count) || 0);
      })
      .catch(() => {
        // A recovery hint must never break the account page.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  const onRecoverOrders = async () => {
    setRecoverState('sending');
    try {
      const res = await storeService.sendClaimLink();
      const sent = Number(res?.data?.sent) || 0;
      setRecoverState(sent > 0 ? 'sent' : 'none');
    } catch {
      setRecoverState('error');
    }
  };

  if (!user) {
    return <Navigate to="/store/login?next=%2Faccount" replace />;
  }

  const onSignOut = async () => {
    await logout();
    navigate('/store', { replace: true });
  };

  const paidCount = (orders || []).filter((order) => PAID_STATUSES.has(order.status)).length;
  const unpaidCount = (orders || []).filter((order) => order.status === 'pending').length;
  const visibleOrders = (orders || []).filter((order) => {
    if (orderFilter === 'paid') return PAID_STATUSES.has(order.status);
    if (orderFilter === 'unpaid') return order.status === 'pending';
    return true;
  });
  const filterCount = (value) => {
    if (value === 'paid') return paidCount;
    if (value === 'unpaid') return unpaidCount;
    return (orders || []).length;
  };

  return (
    <section className="store-account">
      <Helmet>
        <title>Account · Atelnyo Store</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <div className="store-account__head">
        <h1 className="store-title">Account</h1>
        <button type="button" className="store-btn store-btn--ghost" onClick={onSignOut}>
          Sign out
        </button>
      </div>
      <dl>
        <dt>Name</dt>
        <dd>{user.display_name || user.username || '—'}</dd>
        <dt>Email</dt>
        <dd>{user.email || '—'}</dd>
      </dl>

      {unclaimed > 0 && (
        <div className="store-state" role="status">
          <p>
            We found {unclaimed} guest order{unclaimed === 1 ? '' : 's'} placed
            with {user.email}. Email yourself a secure link to add
            {unclaimed === 1 ? ' it' : ' them'} to this account.
          </p>
          <button
            type="button"
            className="store-btn"
            onClick={onRecoverOrders}
            disabled={recoverState === 'sending'}
          >
            {recoverState === 'sending' ? 'Sending…' : 'Email me the link'}
          </button>
          {recoverState === 'sent' && (
            <p className="store-order__hint" role="status">
              Link sent — open it from {user.email} to finish linking.
            </p>
          )}
          {recoverState === 'error' && (
            <p className="store-order__hint" role="alert">
              Could not send the link. Try again in a moment.
            </p>
          )}
        </div>
      )}

      <h2 className="store-account__section-title">My orders</h2>
      {orders === null && !ordersError && (
        <>
          <p className="store-sr-only" role="status">Loading your orders…</p>
          <ul className="store-account__orders" aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <li key={row} className="store-account__order">
                <div className="store-account__order-head">
                  <span className="store-order-skeleton__bar" />
                  <span className="store-order-skeleton__badge" />
                </div>
                <span className="store-order-skeleton__line" />
                <span className="store-order-skeleton__line store-order-skeleton__line--short" />
              </li>
            ))}
          </ul>
        </>
      )}
      {ordersError && (
        <p className="store-state store-state--error" role="alert">
          Your orders could not be loaded.{' '}
          <button
            type="button"
            className="store-btn store-btn--ghost"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            Try again
          </button>
        </p>
      )}
      {orders && !ordersError && orders.length === 0 && (
        <p className="store-state">
          No orders yet. <Link to="/store">Browse the Store</Link>.
        </p>
      )}
      {orders && orders.length > 0 && (
        <div className="store-account__filters" role="group" aria-label="Filter orders">
          {ORDER_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="store-btn store-btn--ghost store-account__filter"
              aria-pressed={orderFilter === option.value}
              onClick={() => setOrderFilter(option.value)}
            >
              {option.label} ({filterCount(option.value)})
            </button>
          ))}
        </div>
      )}
      {orders && orders.length > 0 && visibleOrders.length === 0 && (
        <p className="store-state" role="status">
          {orderFilter === 'paid'
            ? 'No paid orders yet — an order appears here once its payment clears.'
            : 'No unpaid orders — nothing is waiting for payment.'}{' '}
          <button
            type="button"
            className="store-btn store-btn--ghost"
            onClick={() => setOrderFilter('all')}
          >
            Show all orders
          </button>
        </p>
      )}
      {orders && visibleOrders.length > 0 && (
        <ul className="store-account__orders">
          {visibleOrders.map((order) => {
            const status = storeOrderStatus(order.status, false);
            const items = Array.isArray(order.items) ? order.items : [];
            // Paid digital lines carry a signed, expiring link; unpaid orders
            // get an explicit note instead of a silent missing button.
            const readyDownload = items.find((item) => item.download_url);
            const awaitingPayment = order.status === 'pending';
            return (
              <li className="store-account__order" key={order.id}>
                <div className="store-account__order-head">
                  <span>
                    <Link
                      to={storeOrderPath(order.id)}
                      className="store-account__order-id"
                    >
                      Order #{order.id}
                    </Link>
                    <span className="store-account__order-date">{formatDate(order.created_at)}</span>
                  </span>
                  <span
                    className="store-account__order-status"
                    style={{
                      background: `${status.color}1f`,
                      color: status.color,
                      border: `1px solid ${status.color}55`,
                    }}
                  >
                    {status.label}
                  </span>
                </div>
                <p className="store-account__order-items">
                  {items.map((item) => `${item.product_title || 'Item'} ×${item.quantity}`).join(', ') || '—'}
                  {order.total ? ` · ${money(order.total)}` : ''}
                </p>
                {awaitingPayment && (
                  <p className="store-account__order-hint">
                    Not paid yet — your items unlock (and downloads appear) after payment.
                  </p>
                )}
                {readyDownload && (
                  <a
                    className="store-btn store-btn--ghost store-account__download"
                    href={readyDownload.download_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Download {readyDownload.product_title || 'your file'}
                  </a>
                )}
                {order.status === 'pending' && (
                  <Link
                    className="store-btn store-btn--ghost"
                    to={`/store/cart?resume_order=${order.id}`}
                    style={{ marginTop: 8, display: 'inline-block' }}
                  >
                    Pay now
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}

    </section>
  );
}
