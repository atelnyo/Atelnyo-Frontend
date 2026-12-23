import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { storeService } from './storeService';
import { useAuthStore } from './useAuthStore';
import { loadCart, saveCart, setQuantity, removeFromCart } from './cart';
import { useShippingDestinations } from './useShippingDestinations';
import SEOHead from '../components/shared/SEOHead';
import { loadPayPalScript } from '../components/CheckoutModal';
import { paymentConfigService, checkoutService } from '../services/api';
import { SHEETS } from '../routes/sheets';
import { getShippingTaxNotice } from './shippingTaxNotice';

const COUNTRY_DISPLAY_NAMES = new Intl.DisplayNames(['en'], { type: 'region' });

/**
 * Human-readable reason a checkout request failed.
 *
 * The server answers with ``{"detail": ...}``, ``{"error": ...}`` (the
 * checkout action) or field errors such as ``{"guest_email": [...]}``; a
 * blocked or failed request has no body at all. Showing only "Checkout
 * could not be started." hid every one of those reasons — including a
 * session the backend no longer accepts (it then treats the shopper as a
 * guest, so the order is rejected for a missing guest email).
 */
function checkoutErrorMessage(err) {
  const status = err?.response?.status;
  if (status === 401) {
    return 'Your session expired. Sign in again, or check out as a guest.';
  }
  const body = err?.response?.data;
  const direct = body?.detail || body?.error;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  if (body && typeof body === 'object') {
    for (const value of Object.values(body)) {
      const text = Array.isArray(value) ? value[0] : value;
      if (typeof text === 'string' && text.trim()) return text.trim();
    }
  }
  if (!err?.response) {
    return 'We could not reach the store. Check your connection and try again.';
  }
  return 'Checkout could not be started.';
}

export default function StoreCartPage() {
  const [searchParams] = useSearchParams();
  const resumeOrderId = searchParams.get('resume_order');
  // A guest resumes payment from the link in their own email. The signed
  // token travels in the URL (same proof the order page uses) and is handed
  // to both the order read and the payment call.
  const resumeToken = searchParams.get('token') || '';
  const [items, setItems] = useState(() => loadCart());
  // Resuming an existing unpaid order: the items, totals and stock were
  // already reserved at checkout, so the page pays THAT order instead of
  // creating a second one (which would decrement stock twice).
  const [resumeOrder, setResumeOrder] = useState(null);
  const [resumeLoading, setResumeLoading] = useState(Boolean(resumeOrderId));
  const [resumeError, setResumeError] = useState('');
  // Display-only details (name, image, price) fetched per product id.
  // The server recalculates the real total at checkout.
  const [details, setDetails] = useState({});

  useEffect(() => {
    if (!resumeOrderId) {
      setResumeOrder(null);
      setResumeLoading(false);
      setResumeError('');
      return undefined;
    }
    let cancelled = false;
    setResumeLoading(true);
    setResumeError('');
    storeService.getOrder(resumeOrderId, resumeToken)
      .then(({ data }) => {
        if (cancelled) return;
        if (data?.status !== 'pending') {
          setResumeError(`Order #${resumeOrderId} is already ${data?.status || 'closed'}.`);
          setResumeLoading(false);
          return;
        }
        const lines = (data.items || [])
          .filter((item) => item.product)
          .map((item) => ({
            productId: Number(item.product),
            variantId: item.variant == null ? null : Number(item.variant),
            quantity: Number(item.quantity) || 1,
          }));
        if (!lines.length) {
          setResumeError(`Order #${resumeOrderId} has no items to pay for.`);
          setResumeLoading(false);
          return;
        }
        setItems(lines);
        setOrderId(Number(data.id));
        setOrderTotal(data.total);
        setResumeOrder(data);
        // Carry the guest proof into checkout + capture below.
        if (resumeToken) setGuestToken(resumeToken);
        setResumeLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setResumeError(
          err?.response?.status === 404
            ? 'This order was not found on your account.'
            : resumeToken
              ? 'This order link is no longer valid. Open the link in your email again.'
              : 'We could not load this order. Try again from My orders.',
        );
        setResumeLoading(false);
      });
    return () => { cancelled = true; };
  }, [resumeOrderId, resumeToken]);

  useEffect(() => {
    let cancelled = false;
    const ids = [...new Set(items.map((it) => it.productId))];
    ids.forEach((id) => {
      if (details[id]) return;
      storeService.getProduct(id)
        .then(({ data }) => {
          if (!cancelled) setDetails((d) => ({ ...d, [id]: data }));
        })
        .catch(() => {
          // Mark as settled so checkout is never blocked forever by a
          // failed lookup; unknown kinds keep the safe shipping path.
          if (!cancelled) setDetails((d) => (d[id] === undefined ? { ...d, [id]: null } : d));
        });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  // idle | submitting (creating the order) | preparing (waiting for the
  // PayPal buttons) | capturing (buyer approved, settlement in flight) | error
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');
  const [orderId, setOrderId] = useState(null);
  const [txnId, setTxnId] = useState(null);
  const [pendingShippingConfirmation, setPendingShippingConfirmation] = useState(false);
  const [paypalOrderId, setPaypalOrderId] = useState(null);
  // Guest token is kept in memory only: shown once by the server, never stored.
  const [guestToken, setGuestToken] = useState(null);
  const [guestEmail, setGuestEmail] = useState('');
  const [guestName, setGuestName] = useState('');
  // Enabled countries + state/province codes come from the backend policy,
  // so an admin toggling a destination changes this form immediately.
  const [shippingAddress, setShippingAddress] = useState({
    first_name: '', last_name: '', email: '', phone: '', country: 'US',
    region: '', address1: '', address2: '', city: '', zip: '',
  });
  const [shippingQuote, setShippingQuote] = useState(null);
  const [shippingMethod, setShippingMethod] = useState('');
  const [shippingBusy, setShippingBusy] = useState(false);
  const [orderTotal, setOrderTotal] = useState(null);
  // The order whose payment just settled — the empty-cart screen uses it
  // to point the buyer at the tracking page instead of a dead end.
  const [paidOrderId, setPaidOrderId] = useState(null);
  const [loginLink, setLoginLink] = useState(null);
  // Orders the API named as blocking checkout (429 too_many_pending_orders).
  const [blockedPending, setBlockedPending] = useState([]);
  const [pendingBusy, setPendingBusy] = useState(false);
  const [providerShippingConfirmation, setProviderShippingConfirmation] = useState(null);
  const [confirmProviderShipping, setConfirmProviderShipping] = useState(false);
  // Latest checkbox value for the PayPal onApprove closure. The buttons
  // effect must NOT re-run on checkbox toggle (that would destroy and
  // re-render the PayPal buttons mid-approval), so onApprove reads the
  // ref instead of the state captured at render time.
  const confirmShippingRef = useRef(false);
  useEffect(() => {
    confirmShippingRef.current = confirmProviderShipping;
  }, [confirmProviderShipping]);
  const [showShippingForm, setShowShippingForm] = useState(false);
  const [shippingFormAnimating, setShippingFormAnimating] = useState(false);
  const [shippingFieldErrors, setShippingFieldErrors] = useState({});
  const user = useAuthStore((s) => s.user);
  const buttonsRef = useRef(null);
  // Product kinds arrive asynchronously. While they are unknown we assume
  // shipping may be needed — otherwise "Proceed to Payment" shows with no
  // address form and the server rejects the order for missing shipping.
  const detailsReady = items.every((line) => details[line.productId] !== undefined);
  // A failed lookup settles to ``null`` (checkout must not wait forever), but
  // it tells us nothing about the kind: treat it as shipping-capable so a
  // physical line is never sent without a destination. Only digital is proven
  // safe to skip.
  const kindUnknown = items.some((line) => {
    const detail = details[line.productId];
    return detail === null || detail === undefined;
  });
  const requiresShipping = items.some((line) => details[line.productId]?.kind === 'physical') || kindUnknown;
  const hasPrintifyItems = items.some((line) => details[line.productId]?.printify_product_id);
  // A resumed order already captured its shipping address/method.
  // Require shipping details upfront for NEW physical items only.
  const needsShippingForm = requiresShipping && !resumeOrder;
  const destinationItems = detailsReady
    ? items.filter((line) => details[line.productId]?.kind === 'physical')
    : [];
  const { destinations, profilesComplete, loading: destinationsLoading } = useShippingDestinations(destinationItems);
  const hasShippingDestinations = destinations.length > 0;

  // One label per in-flight step so the Checkout button always says what is
  // happening instead of flickering back to "Checkout" while the payment
  // surface below it is still being prepared.
  const busyLabel = {
    submitting: 'Starting checkout',
    preparing: 'Preparing payment',
    capturing: 'Confirming payment',
  }[status] || '';

  const update = (next) => {
    setItems(next);
    saveCart(next);
    setShippingQuote(null);
    setShippingMethod('');
    setOrderTotal(null);
    window.dispatchEvent(new Event('store-cart-changed'));
  };

  // The cart can change under this page: signing in moves the guest lines
  // onto the account, signing out returns to the (empty) guest cart. Reload
  // from storage so the page never keeps showing a previous account's items.
  useEffect(() => {
    const refresh = () => setItems(loadCart());
    window.addEventListener('store-cart-changed', refresh);
    return () => window.removeEventListener('store-cart-changed', refresh);
  }, []);

  // Render PayPal buttons once the server has created the PayPal order.
  useEffect(() => {
    if (!paypalOrderId || !buttonsRef.current) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const cfg = await paymentConfigService.config();
        if (!cfg?.data?.configured || !cfg?.data?.client_id) {
          setMessage('PayPal is not configured.');
          setStatus('error');
          return;
        }
        const pp = await loadPayPalScript(cfg.data.client_id, cfg.data.sandbox, 'capture');
        if (cancelled || !buttonsRef.current) return;
        buttonsRef.current.innerHTML = '';
        pp.Buttons({
          createOrder: () => paypalOrderId,
          onApprove: async (data) => {
            // Settlement takes a round-trip; say so instead of looking idle.
            setStatus('capturing');
            try {
              await checkoutService.capturePaypal(
                txnId, data.orderID || paypalOrderId, guestToken, confirmShippingRef.current,
              );
              update([]);
              setPaidOrderId(orderId);
              setPaypalOrderId(null);
              setMessage(`Payment received for order #${orderId}.`);
              setStatus('idle');
            } catch (err) {
              const body = err?.response?.data || {};
              if (body.code === 'shipping_confirmation_required' && body.shipping_address) {
                setProviderShippingConfirmation(body.shipping_address);
                setPendingShippingConfirmation(true);
                setConfirmProviderShipping(false);
              }
              setMessage(String(body.error || 'Payment could not be confirmed.'));
              setStatus('error');
            }
          },
          onError: () => {
            setMessage('PayPal is unavailable right now.');
            setStatus('error');
          },
        }).render(buttonsRef.current).then(() => {
          if (cancelled) return;
          // The buttons are on screen now — the status quo ante is back.
          setStatus('idle');
        });
      } catch (err) {
        if (!cancelled) {
          // A deadline miss is not the same failure as a blocked SDK: say
          // which one happened so the shopper knows what to try next.
          setMessage(err?.code === 'timeout'
            ? 'PayPal took too long to load. Check your connection and press Checkout again.'
            : 'PayPal is unavailable right now.');
          setStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paypalOrderId, txnId, orderId, guestToken]);

  const onQty = (line, quantity) =>
    update(setQuantity(items, { ...line, quantity }));
  const onRemove = (line) => update(removeFromCart(items, line));

  const onShippingAddressChange = (event) => {
    const { name, value } = event.target;
    setShippingAddress((current) => ({
      ...current,
      [name]: value,
      // US and CA use different code sets, so switching country invalidates
      // the picked province; make the shopper choose it again.
      ...(name === 'country' ? { region: '' } : {}),
    }));
    setShippingQuote(null);
    setShippingMethod('');
    setOrderTotal(null);
    setProviderShippingConfirmation(null);
    setConfirmProviderShipping(false);
    if (shippingFieldErrors[name]) {
      setShippingFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    if (message && message.toLowerCase().includes('required')) {
      setMessage('');
    }
  };

  const onQuoteShipping = async () => {
    setShippingBusy(true);
    setMessage('');
    setProviderShippingConfirmation(null);
    setConfirmProviderShipping(false);
    setShippingQuote(null);
    setShippingMethod('');

    const requiredFields = [
      ['country', 'Country'],
      ['first_name', 'First name'],
      ['last_name', 'Last name'],
      ['email', 'Email'],
      ['phone', 'Phone number'],
      ['address1', 'Address line 1'],
      ['city', 'City'],
      ['zip', 'Postal / ZIP code'],
    ];
    const countryEntryForValidation = destinations.find(
      (country) => country.code === shippingAddress.country,
    );
    if ((countryEntryForValidation?.regions || []).length > 0) {
      requiredFields.push(['region', 'State / Province / Region']);
    }
    const errors = {};
    requiredFields.forEach(([key, label]) => {
      if (key === 'email') {
        const emailVal = shippingAddress.email || user?.email || guestEmail;
        if (!emailVal || !emailVal.trim() || !emailVal.includes('@')) {
          errors[key] = true;
        }
      } else if (!shippingAddress[key] || !String(shippingAddress[key]).trim()) {
        errors[key] = true;
      }
    });
    if (!destinations.some((country) => country.code === shippingAddress.country)) {
      errors.country = true;
    }
    setShippingFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setMessage('Please complete all required shipping fields.');
      setShippingBusy(false);
      // Scroll to shipping form
      setTimeout(() => {
        const el = document.querySelector('.store-shipping-address');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 50);
      return;
    }
    setShippingFieldErrors({});

    try {
      const response = await storeService.quoteShipping(
        items.map((line) => ({
          product_id: line.productId,
          variant_id: line.variantId,
          quantity: line.quantity,
        })),
        { ...shippingAddress, email: shippingAddress.email || user?.email || guestEmail },
      );
      const quote = response?.data || {};
      setShippingQuote(quote);
      if (quote.status !== 'ELIGIBLE') {
        setMessage(quote.warnings?.join(' ') || 'Shipping could not be verified for this address.');
      } else {
        // Pre-select the server-recommended (or first) method so the shopper
        // is not stuck on "Choose an available shipping method" after
        // filling everything. They can still pick another method below.
        const auto = quote.selected_shipping_method || quote.shipping_methods?.[0]?.id || '';
        if (auto) setShippingMethod(auto);
        setMessage('');
      }
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.response?.data?.error || 'Shipping could not be checked. Try again.';
      setMessage(String(detail));
    } finally {
      setShippingBusy(false);
    }
  };

  const onCheckout = async (resumeExistingPayment = false) => {
    // onClick passes a SyntheticEvent as the first arg — only honour an
    // explicit boolean true, otherwise a fresh checkout would send
    // pending_shipping_confirmation:true and the backend answers 409
    // "No pending shipping confirmation was found."
    const resume = resumeExistingPayment === true;
    if (!items.length) return;
    if (!detailsReady && !resume) {
      setMessage('Loading product details… try again in a moment.');
      setStatus('error');
      return;
    }
    if (pendingShippingConfirmation && (!providerShippingConfirmation || !confirmProviderShipping)) {
      setMessage('Review and confirm the final payment-provider delivery address to continue.');
      return;
    }
    const resumeExistingOrder = pendingShippingConfirmation || Boolean(resumeOrder);
    // Require shipping quote and method for physical items
    if (!resumeExistingOrder && needsShippingForm) {
      if (!shippingQuote) {
        setMessage('Check shipping options for your address before checkout.');
        setStatus('error');
        return;
      }
      if (shippingQuote.status !== 'ELIGIBLE') {
        setMessage(shippingQuote.warnings?.join(' ') || 'Shipping is not available for this address. Check shipping options or update your address.');
        setStatus('error');
        return;
      }
      if (shippingQuote.shipping_methods?.length && !shippingMethod) {
        setMessage('Choose an available shipping method before checkout.');
        setStatus('error');
        return;
      }
    }
    const guest = !user && !resumeOrder;
    if (guest && (!guestEmail.trim() || !guestEmail.includes('@'))) {
      setMessage('Enter a valid email to check out.');
      setStatus('error');
      return;
    }
    setStatus('submitting');
    setMessage('');
    if (!pendingShippingConfirmation) {
      setProviderShippingConfirmation(null);
      setConfirmProviderShipping(false);
    }
    setLoginLink(null);
    setOrderTotal(null);
    try {
      // Only create another order for a new checkout. A shipping confirmation
      // resumes the same provider order; it never creates or charges twice.
      let orderRes = { data: { id: orderId, total: orderTotal, guest_token: guestToken } };
      try {
        if (!resumeExistingOrder && !resumeOrder) orderRes = await storeService.createOrder(
        items.map((it) => ({
          product_id: it.productId,
          variant_id: it.variantId,
          quantity: it.quantity,
        })),
        guest ? { email: guestEmail.trim(), name: guestName.trim() } : null,
        requiresShipping ? {
          ...shippingAddress,
          email: shippingAddress.email || user?.email || guestEmail.trim(),
        } : null,
        requiresShipping ? (shippingMethod || null) : null,
        );
      } catch (err) {
        if (err?.response?.data?.code === 'account_exists') {
          const next = encodeURIComponent('/store/cart');
          setMessage('An account already uses this email. Sign in to check out with it.');
          setLoginLink(`/store/login?next=${next}`);
          setStatus('error');
          return;
        }
        throw err;
      }
      const resolvedOrderId = resumeOrder?.id || orderRes?.data?.id || orderId;
      setOrderTotal(orderRes?.data?.total ?? orderTotal);
      const token = orderRes?.data?.guest_token || guestToken || null;
      setGuestToken(token);
      const payRes = await storeService.checkoutOrder(
        resolvedOrderId, 'paypal', token, resume,
      );
      const pay = payRes?.data || {};
      if (!pay.paypal_order_id) {
        setMessage('Payment is not available right now.');
        setStatus('error');
        return;
      }
      setOrderId(resolvedOrderId);
      setBlockedPending([]);
      setTxnId(pay.transaction_id);
      setPaypalOrderId(pay.paypal_order_id);
      setPendingShippingConfirmation(false);
      setProviderShippingConfirmation(null);
      setConfirmProviderShipping(false);
      setMessage('');
      // The pending order changes the header's unpaid badge.
      window.dispatchEvent(new Event('store-orders-changed'));
      // Stay in "preparing" until the buttons have actually rendered: the
      // config fetch + PayPal SDK download + render used to happen against
      // an empty area under the button, which reads as "checkout is broken"
      // (especially on a slow connection). The placeholder below covers it.
      setStatus('preparing');
    } catch (err) {
      const body = err?.response?.data;
      // The cap is actionable: the API returns the orders holding the stock,
      // so the shopper can cancel one here instead of being told to "pay or
      // cancel" a list they cannot see.
      setBlockedPending(
        body?.code === 'too_many_pending_orders' && Array.isArray(body.pending_orders)
          ? body.pending_orders
          : [],
      );
      setMessage(checkoutErrorMessage(err));
      // A shopper the UI still shows as signed in, but whose token the API no
      // longer accepts, lands in the server's guest branch and is rejected
      // for a missing guest email (400 {"guest_email": ...}). Offer the
      // sign-in route instead of a dead-end error.
      if (err?.response?.status === 401 || (user && body?.guest_email)) {
        setLoginLink(`/store/login?next=${encodeURIComponent('/store/cart')}`);
      }
      setStatus('error');
    }
  };

  // Retry the capture on the SAME PayPal order with the address confirmed.
  // The backend confirms the address AND captures in this single call, so
  // no new order/transaction is created and the 409 resume path
  // (checkout/order with pending_shipping_confirmation) is never needed.
  const onConfirmShipping = async () => {
    if (!txnId || !paypalOrderId) return;
    if (!confirmProviderShipping) {
      setMessage('Review and confirm the final payment-provider delivery address to continue.');
      return;
    }
    setStatus('capturing');
    setMessage('');
    try {
      await checkoutService.capturePaypal(txnId, paypalOrderId, guestToken, true);
      update([]);
      setPaidOrderId(orderId);
      setPaypalOrderId(null);
      setPendingShippingConfirmation(false);
      setProviderShippingConfirmation(null);
      setConfirmProviderShipping(false);
      setMessage(`Payment received for order #${orderId}.`);
      setStatus('idle');
      window.dispatchEvent(new Event('store-orders-changed'));
    } catch (err) {
      const body = err?.response?.data || {};
      if (body.code === 'shipping_confirmation_required' && body.shipping_address) {
        setProviderShippingConfirmation(body.shipping_address);
        setPendingShippingConfirmation(true);
        setConfirmProviderShipping(false);
      }
      setMessage(String(body.error || 'Payment could not be confirmed.'));
      setStatus('error');
    }
  };

  // Release one unpaid order and retry the checkout with a clean slot: the
  // cancel frees both the stock it reserved and the cap it counted against.
  const cancelPendingAndRetry = async (pendingId) => {
    setPendingBusy(true);
    setMessage('');
    setStatus('idle');
    try {
      await storeService.cancelOrder(pendingId, '');
      window.dispatchEvent(new Event('store-orders-changed'));
      setBlockedPending((rows) => rows.filter((row) => String(row.id) !== String(pendingId)));
      setPendingBusy(false);
      await onCheckout(false);
    } catch (err) {
      setPendingBusy(false);
      setStatus('error');
      setMessage(String(
        err?.response?.data?.detail
        || 'Could not cancel that order. Open it from My Orders and cancel it there.',
      ));
    }
  };

  if (resumeLoading) {
    return (
      <section className="store-cart-empty" role="status">
        <SEOHead title="Resume payment" url="/store/cart" noindex />
        <h1 className="store-title">Resume payment</h1>
        <p className="store-state">Loading order #{resumeOrderId}…</p>
      </section>
    );
  }

  if (resumeError) {
    return (
      <section className="store-cart-empty" role="alert">
        <SEOHead title="Resume payment" url="/store/cart" noindex />
        <h1 className="store-title">Resume payment</h1>
        <p className="store-state store-state--error">{resumeError}</p>
        <Link to="/account" className="store-btn">Back to My orders</Link>
      </section>
    );
  }

  if (!items.length) {
    return (
      <section className="store-cart-empty" role="status">
        <SEOHead title="Cart" url="/store/cart" noindex />
        <div className="store-cart-empty__icon" aria-hidden="true">🛒</div>
        <h1 className="store-title">Your cart is empty</h1>
        {paidOrderId ? (
          <>
            <p className="store-state">
              <strong>Payment received for order #{paidOrderId}.</strong>{' '}
              {user
                ? 'Track its status, downloads and delivery from My Orders.'
                : 'Check your email for the link that creates your account and lets you track this order.'}
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
              {user && (
                <Link to={SHEETS.BUSINESS_MY_ORDER_URL(paidOrderId)} className="store-btn store-cart-empty__cta">
                  View order #{paidOrderId}
                </Link>
              )}
              {user && (
                <Link to={SHEETS.BUSINESS_MY_ORDERS} className="store-btn store-btn--ghost">
                  View my orders
                </Link>
              )}
              <Link to="/store" className="store-btn store-btn--ghost">Continue shopping</Link>
            </div>
          </>
        ) : (
          <>
            <p className="store-state">Looks like you haven't added anything yet.</p>
            <Link to="/store" className="store-btn store-cart-empty__cta">Continue shopping</Link>
          </>
        )}
      </section>
    );
  }

  return (
    <section>
      <style>{`
        @keyframes slideDown {
          from {
            max-height: 0;
            opacity: 0;
            transform: translateY(-10px);
          }
          to {
            max-height: 2000px;
            opacity: 1;
            transform: translateY(0);
          }
        }
        .store-shipping-address--animate {
          animation: slideDown 0.4s ease-out;
        }
      `}</style>
      <SEOHead title={resumeOrder ? 'Resume payment' : 'Cart'} url="/store/cart" noindex />
      <h1 className="store-title">{resumeOrder ? `Resume payment · Order #${resumeOrder.id}` : 'Cart'}</h1>
      {!resumeOrder && (
        <ol className="store-checkout-progress" aria-label="Checkout progress">
          <li className="is-current" aria-current="step"><span>1</span> Cart</li>
          <li className={showShippingForm ? 'is-current' : ''}><span>2</span> Address</li>
          <li className={shippingQuote?.status === 'ELIGIBLE' && shippingMethod ? 'is-current' : ''}><span>3</span> Shipping</li>
          <li className={paypalOrderId ? 'is-current' : ''}><span>4</span> Payment</li>
        </ol>
      )}
      {resumeOrder && (
        <p className="store-state" role="status">
          This order is still waiting for payment. Your items and stock are
          reserved — paying now completes this same order.
        </p>
      )}
      <ul className="store-cart">
        {items.map((line) => {
          const detail = details[line.productId];
          const variant = detail?.variants?.find((entry) => entry.id === line.variantId);
          const unit = Number(variant?.price ?? detail?.price);
          const lineTotal = Number.isFinite(unit) ? unit * line.quantity : null;
          return (
          <li key={`${line.productId}-${line.variantId ?? 'base'}`} className="store-cart__line">
            {detail?.image_url && (
              <img className="store-cart__img" src={detail.image_url} alt="" />
            )}
            <div className="store-cart__info">
              <span className="store-cart__title">{detail?.title || 'Loading product…'}</span>
              {variant && (variant.name || variant.size || variant.color) && (
                <span className="store-cart__variant">{[variant.color, variant.size].filter(Boolean).join(' / ') || variant.name}</span>
              )}
              <span className="store-cart__price">
                {lineTotal == null ? '' : new Intl.NumberFormat('en-US', { style: 'currency', currency: detail.currency || 'USD' }).format(lineTotal)}
              </span>
            </div>
            {!resumeOrder && (
            <div className="store-cart__actions">
            <div className="store-cart__qty" role="group" aria-label="Quantity">
              <button
                type="button"
                aria-label="Decrease quantity"
                disabled={line.quantity <= 1}
                onClick={() => onQty(line, Math.max(1, line.quantity - 1))}
              >
                −
              </button>
              <span aria-live="polite">{line.quantity}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={line.quantity >= 99}
                onClick={() => onQty(line, Math.min(99, line.quantity + 1))}
              >
                +
              </button>
            </div>
            <button type="button" className="store-cart__remove" onClick={() => onRemove(line)}>
              Remove
            </button>
            </div>
            )}
          </li>
          );
        })}
      </ul>
      <p className="store-state">
        {resumeOrder
          ? 'This order keeps the total and shipping quoted when you first checked out.'
          : 'Totals are calculated by the server at checkout.'}
      </p>
      {!user && !resumeOrder && !showShippingForm && (
        <div className="store-guest">
          <label>
            Email (receipt and order access)
            <input
              type="email"
              autoComplete="email"
              required
              value={guestEmail}
              onChange={(e) => { setGuestEmail(e.target.value); setShippingQuote(null); setShippingMethod(''); setShowShippingForm(false); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (needsShippingForm && guestEmail.trim() && guestEmail.includes('@') && !shippingBusy) {
                    setShippingFormAnimating(true);
                    setShowShippingForm(true);
                    setTimeout(() => setShippingFormAnimating(false), 400);
                  }
                }
              }}
            />
          </label>
          <label>
            Name (optional)
            <input
              type="text"
              autoComplete="name"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
            />
          </label>
        </div>
      )}
      {!user && showShippingForm && (
        <div className="store-guest" style={{ opacity: 0.7 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <strong>Contact</strong>
              <div style={{ fontSize: '0.875rem', color: 'var(--store-muted)' }}>{guestEmail}</div>
              {guestName && <div style={{ fontSize: '0.875rem', color: 'var(--store-muted)' }}>{guestName}</div>}
            </div>
            <button
              type="button"
              className="store-btn--ghost"
              style={{ padding: '6px 12px', fontSize: '0.875rem' }}
              onClick={() => setShowShippingForm(false)}
            >
              Edit
            </button>
          </div>
        </div>
      )}
      {!detailsReady && (
        <p className="store-state" role="status">Loading product details…</p>
      )}
      {detailsReady && needsShippingForm && !showShippingForm && (
        <button
          type="button"
          className="store-btn"
          style={{ marginTop: '1rem', width: '100%' }}
          disabled={(!user && (!guestEmail.trim() || !guestEmail.includes('@'))) || shippingBusy}
          onClick={() => {
            setShippingFormAnimating(true);
            setShowShippingForm(true);
            setShippingFieldErrors({});
            setMessage('');
            setTimeout(() => setShippingFormAnimating(false), 400);
          }}
        >
          Continue to shipping address
        </button>
      )}
      {needsShippingForm && showShippingForm && (
        <div
          className={`store-shipping-address ${shippingFormAnimating ? 'store-shipping-address--animate' : ''}`}
          style={{ animation: shippingFormAnimating ? 'slideDown 0.4s ease-out' : 'none', overflow: 'hidden' }}
        >
          <div className="store-shipping-address__header">
            <h3 className="store-shipping-address__title">Shipping Information</h3>
            <p className="store-shipping-address__subtitle">Step 2 — Enter the exact delivery address, then check available shipping options.</p>
          </div>
          <div className="store-shipping-address__grid">
            {[
              ['first_name', 'First name'], ['last_name', 'Last name'],
              ['email', 'Email'], ['phone', 'Phone number'],
              ['country', 'Country'], ['city', 'City'],
              ['region', 'State / Province / Region'], ['zip', 'Postal / ZIP code'],
              ['address1', 'Address line 1'], ['address2', 'Apartment, suite, etc. (optional)'],
            ].map(([name, label]) => (
              <label key={name} className="store-shipping-address__field">
                <span className="store-shipping-address__label">
                  {label}
                  {(!label.includes('optional')
                    && (name !== 'region'
                      || (destinations.find((country) => country.code === shippingAddress.country)?.regions || []).length > 0)) && (
                    <span style={{ color: '#dc2626', marginLeft: '4px' }}>*</span>
                  )}
                </span>
                {name === 'country' ? (
                  <select
                    name="country"
                    autoComplete="country"
                    value={destinations.some((country) => country.code === shippingAddress.country)
                      ? shippingAddress.country
                      : ''}
                    onChange={onShippingAddressChange}
                    disabled={!hasShippingDestinations || destinationsLoading}
                    required
                    style={shippingFieldErrors.country ? { borderColor: '#dc2626', boxShadow: '0 0 0 3px rgba(220, 38, 38, 0.08)' } : {}}
                  >
                    <option value="">
                      {hasShippingDestinations ? 'Select country' : 'No destinations available for this cart'}
                    </option>
                    {destinations.map((country) => {
                      const displayName = country.name === country.code
                        ? COUNTRY_DISPLAY_NAMES.of(country.code) || country.code
                        : country.name;
                      return (
                        <option key={country.code} value={country.code}>
                          {displayName} ({country.code})
                        </option>
                      );
                    })}
                  </select>
                ) : name === 'region' ? (
                  (destinations.find((country) => country.code === shippingAddress.country)?.regions || []).length ? (
                    <select
                      name="region"
                      autoComplete="address-level1"
                      value={shippingAddress.region}
                      onChange={onShippingAddressChange}
                      required={(destinations.find((country) => country.code === shippingAddress.country)?.regions || []).length > 0}
                      style={shippingFieldErrors.region ? { borderColor: '#dc2626', boxShadow: '0 0 0 3px rgba(220, 38, 38, 0.08)' } : {}}
                    >
                      <option value="">Select state / province</option>
                      {(destinations.find((country) => country.code === shippingAddress.country)?.regions || []).map((region) => (
                        <option key={region.code} value={region.code}>{region.code} — {region.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      name="region"
                      type="text"
                      autoComplete="address-level1"
                      value={shippingAddress.region}
                      onChange={onShippingAddressChange}
                      required={(destinations.find((country) => country.code === shippingAddress.country)?.regions || []).length > 0}
                      placeholder="State / Province / Region (if applicable)"
                      style={shippingFieldErrors.region ? { borderColor: '#dc2626', boxShadow: '0 0 0 3px rgba(220, 38, 38, 0.08)' } : {}}
                    />
                  )
                ) : (
                  <input
                    name={name}
                    type={name === 'email' ? 'email' : name === 'phone' ? 'tel' : 'text'}
                    autoComplete={name === 'address1' ? 'address-line1' : name === 'address2' ? 'address-line2' : name === 'zip' ? 'postal-code' : name === 'city' ? 'address-level2' : name === 'email' ? 'email' : name === 'first_name' ? 'given-name' : name === 'last_name' ? 'family-name' : name === 'phone' ? 'tel' : name}
                    value={name === 'email' && shippingAddress.email === '' && !user ? guestEmail : shippingAddress[name] || (name === 'email' && user ? user.email || '' : shippingAddress[name])}
                    onChange={onShippingAddressChange}
                    required={!label.includes('optional')}
                    style={shippingFieldErrors[name] ? { borderColor: '#dc2626', boxShadow: '0 0 0 3px rgba(220, 38, 38, 0.08)' } : {}}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && name === 'phone') {
                        e.preventDefault();
                        onQuoteShipping();
                      }
                    }}
                  />
                )}
                {shippingFieldErrors[name] && <span style={{ fontSize: '0.75rem', color: '#dc2626' }}>Required</span>}
              </label>
            ))}
          </div>
          {shippingAddress.country && (
            (() => {
              const countryEntry = destinations.find((country) => country.code === shippingAddress.country);
              const notice = countryEntry?.tax_notice
                ? {
                    title: countryEntry.tax_notice.title,
                    text: countryEntry.tax_notice.text,
                    source: countryEntry.tax_notice.source,
                  }
                : getShippingTaxNotice(
                    shippingAddress.country,
                    countryEntry?.name || shippingAddress.country,
                  );
              if (!notice) return null;
              return (
            <p className="store-shipping-tax-note" role="note">
              <strong>{notice.title}: </strong>
              {notice.text}
              {notice.source && (
                <>
                  {' '}
                  <a href={notice.source} target="_blank" rel="noopener noreferrer">
                    Official customs guidance
                  </a>
                  .
                </>
              )}
            </p>
              );
            })()
          )}
          {destinationsLoading && (
            <p className="store-shipping-profile-note" role="status">
              Checking shipping destinations for this cart…
            </p>
          )}
          {!destinationsLoading && !profilesComplete && (
            <p className="store-shipping-profile-note" role="status">
              Some Printify shipping profiles are not synced yet. Listed destinations may be limited;
              the live Printify quote will confirm whether this cart can ship to your address.
            </p>
          )}
          {!destinationsLoading && !hasShippingDestinations && (
            <p className="store-shipping-profile-note" role="alert">
              Printify shipping profiles show no destination supported by every item in this cart.
              Remove an item or contact the seller.
            </p>
          )}
          <button type="button" className="store-btn store-shipping-address__submit" onClick={onQuoteShipping} disabled={shippingBusy || destinationsLoading || !hasShippingDestinations}>
            {shippingBusy ? 'Checking shipping…' : 'Calculate & choose shipping'}
          </button>
          {shippingQuote?.status === 'ELIGIBLE' && shippingQuote.shipping_methods?.length > 0 && (
            <div className="store-shipping-methods" role="group" aria-label="Shipping method">
              <p className="store-shipping-methods__title">Step 3 — Select shipping method</p>
              {shippingQuote.shipping_methods.map((method) => (
                <label key={method.id} className="store-shipping-methods__option">
                  <input type="radio" name="shipping_method" value={method.id}
                    checked={shippingMethod === method.id}
                    onChange={() => { setShippingMethod(method.id); setMessage(''); }} />
                  <div className="store-shipping-methods__info">
                    <span className="store-shipping-methods__name">{method.name}</span>
                    {method.estimate && (
                      <span className="store-shipping-methods__eta">{method.estimate}</span>
                    )}
                    <span className="store-shipping-methods__price">{new Intl.NumberFormat('en-US', { style: 'currency', currency: method.currency || 'USD' }).format(Number(method.price))}</span>
                  </div>
                </label>
              ))}
            </div>
          )}
          {shippingQuote?.status === 'ELIGIBLE' && shippingQuote.shipping_methods?.length > 0 && shippingMethod && (
            <p className="store-shipping-summary" role="status">
              Shipping cost: {new Intl.NumberFormat('en-US', { style: 'currency', currency: shippingQuote.currency || 'USD' }).format(Number(shippingQuote.shipping_methods.find((method) => method.id === shippingMethod)?.price || 0))}
              {shippingQuote.shipping_methods.find((method) => method.id === shippingMethod)?.estimate
                ? ` · ${shippingQuote.shipping_methods.find((method) => method.id === shippingMethod).estimate}`
                : ''}
            </p>
          )}
        </div>
      )}

      {shippingQuote?.status === 'ELIGIBLE' && shippingQuote.shipping_methods?.length > 0 && shippingMethod && (() => {
        const subtotal = items.reduce((sum, line) => {
          const detail = details[line.productId];
          const variant = detail?.variants?.find((entry) => entry.id === line.variantId);
          const price = Number(variant?.price ?? detail?.price);
          return sum + (Number.isFinite(price) ? price * line.quantity : 0);
        }, 0);
        const method = shippingQuote.shipping_methods.find((entry) => entry.id === shippingMethod);
        return method && (
          <p className="store-state" role="status">
            Estimated total: {new Intl.NumberFormat('en-US', { style: 'currency', currency: method.currency || 'USD' }).format(subtotal + Number(method.price))}
          </p>
        );
      })()}
      {providerShippingConfirmation && (
        <fieldset className="store-shipping-address" aria-label="Confirm payment provider shipping address">
          <legend>Confirm the final delivery address</legend>
          <address>
            {[providerShippingConfirmation.first_name, providerShippingConfirmation.last_name].filter(Boolean).join(' ')}<br />
            {providerShippingConfirmation.address1}<br />
            {providerShippingConfirmation.address2 && <>{providerShippingConfirmation.address2}<br /></>}
            {[providerShippingConfirmation.city, providerShippingConfirmation.region, providerShippingConfirmation.zip].filter(Boolean).join(', ')}<br />
            {providerShippingConfirmation.country}
          </address>
          <label>
            <input
              type="checkbox"
              checked={confirmProviderShipping}
              onChange={(event) => setConfirmProviderShipping(event.target.checked)}
            />
            I confirm this is the delivery address. Billing details are not used for shipping.
          </label>
          <button
            type="button"
            className="store-btn"
            disabled={!confirmProviderShipping || Boolean(busyLabel)}
            onClick={onConfirmShipping}
          >
            Confirm address and continue
          </button>
          <p className="store-state">We will resume the same PayPal payment. The payment will not be captured unless the final destination remains eligible at the quoted shipping cost.</p>
        </fieldset>
      )}
      {orderTotal !== null && (
        <p className="store-state" role="status">
          Order total including verified shipping: {new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(orderTotal))}
        </p>
      )}
      {/* A group, not a second alert: the error paragraph below is already
          the announcement, and two live regions turn one failure into two
          overlapping interruptions. */}
      {blockedPending.length > 0 && (
        <div
          className="store-pending-orders"
          role="group"
          aria-label="Unpaid orders blocking checkout"
        >
          <p>
            {blockedPending.length === 1
              ? 'An unpaid order is still holding your items.'
              : `${blockedPending.length} unpaid orders are still holding your items.`}
            {' '}Pay one, or cancel it here to free the stock and try again.
          </p>
          <ul>
            {blockedPending.map((row) => (
              <li key={row.id}>
                <Link to={SHEETS.BUSINESS_MY_ORDER_URL(row.id)}>Order #{row.id}</Link>
                {row.total ? ` — ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(row.total))}` : ''}
                {user ? (
                  <button
                    type="button"
                    className="store-btn store-btn--ghost"
                    disabled={pendingBusy}
                    onClick={() => cancelPendingAndRetry(row.id)}
                  >
                    {pendingBusy ? 'Cancelling…' : 'Cancel and retry'}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          {!user && (
            <p className="store-state">
              Sign in to cancel an unpaid order, or pay it from the link in your email.
            </p>
          )}
        </div>
      )}
      {(() => {
        // While the provider-address confirmation is open, the ONLY way
        // forward is its own button (same PayPal order capture). Hiding the
        // main CTA prevents starting a second order that orphans the first.
        if (providerShippingConfirmation) {
          return null;
        }
        const shippingReady = Boolean(resumeOrder) || !needsShippingForm || (shippingQuote?.status === 'ELIGIBLE' && shippingQuote.shipping_methods?.length > 0 && shippingMethod);
        const guestReady = Boolean(resumeOrder) || user || (guestEmail.trim() && guestEmail.includes('@'));
        if (!shippingReady || !guestReady) {
          return null;
        }
        return (
          <button
            type="button"
            className="store-btn store-cart__checkout"
            onClick={() => onCheckout(false)}
            disabled={Boolean(busyLabel)}
          >
            {busyLabel ? (
              <span className="store-cart__busy" role="status" aria-label={busyLabel}>
                {busyLabel}<span className="store-cart__dots" aria-hidden="true"><i /><i /><i /></span>
              </span>
            ) : (
              resumeOrder ? 'Resume payment' : 'Proceed to Payment'
            )}
          </button>
        );
      })()}
      {paypalOrderId && status === 'preparing' && (
        <div className="store-paypal-loading" role="status" aria-live="polite">
          <span className="store-paypal-loading__button" aria-hidden="true" />
          <p>Loading secure payment options…</p>
        </div>
      )}
      {paypalOrderId && <div ref={buttonsRef} className="store-paypal" />}
      {message && (
        <p role={status === 'error' ? 'alert' : 'status'} className={status === 'error' ? 'store-state store-state--error' : 'store-state'}>
          {message}
          {loginLink && <> <Link to={loginLink}>Sign in</Link></>}
        </p>
      )}
    </section>
  );
}
