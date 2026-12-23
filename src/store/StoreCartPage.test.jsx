// @vitest-environment jsdom
/**
 * StoreCartPage — checkout preparation states.
 *
 * The PayPal buttons are rendered by the SDK *after* the order exists
 * (POST /api/store-ish checkout → /api/checkout/order/ → the config endpoint
 * → the SDK download), and all of that used to happen against an empty area
 * under the Checkout button: shoppers saw a blank panel and assumed the
 * checkout had failed. These tests pin the placeholder that covers it and
 * the button label that goes with it.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const getProduct = vi.fn();
const getOrder = vi.fn();
const createOrder = vi.fn();
const cancelOrder = vi.fn();
const capturePaypal = vi.fn();
const checkoutOrder = vi.fn();
const quoteShipping = vi.fn();
const shippingDestinations = vi.fn();
const config = vi.fn();
const loadPayPalScript = vi.fn();
let paypalCallbacks;
let renderButtons; // what paypal.Buttons().render() returns for this test

vi.mock('./storeService', () => ({
  storeService: {
    getProduct: (...args) => getProduct(...args),
    getOrder: (...args) => getOrder(...args),
    createOrder: (...args) => createOrder(...args),
    cancelOrder: (...args) => cancelOrder(...args),
    quoteShipping: (...args) => quoteShipping(...args),
    shippingDestinations: (...args) => shippingDestinations(...args),
    checkoutOrder: (...args) => checkoutOrder(...args),
    claimOrder: vi.fn(),
  },
}));

// Mutable so a single test can act as a signed-out guest.
const authState = vi.hoisted(() => ({ user: { id: 1, username: 'buyer' } }));
vi.mock('./useAuthStore', () => ({
  useAuthStore: (selector) => selector({ user: authState.user }),
}));

vi.mock('../services/api', () => ({
  paymentConfigService: { config: (...args) => config(...args) },
  checkoutService: { capturePaypal: (...args) => capturePaypal(...args) },
}));

// The SDK loader lives in CheckoutModal; stub the module so the modal itself
// never loads here.
vi.mock('../components/CheckoutModal', () => ({
  loadPayPalScript: (...args) => loadPayPalScript(...args),
}));

import StoreCartPage from './StoreCartPage';
import { saveCart } from './cart';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

const renderCartAt = (path = '/store/cart') =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <StoreCartPage />
      </MemoryRouter>
    </HelmetProvider>,
  );

const renderCart = () => renderCartAt();

// The cart's primary CTA is "Proceed to Payment" (the Checkout label was
// retired when the shipping-first flow landed).
const startCheckout = async () => {
  // Checkout stays blocked until product kinds load (shipping safety).
  await waitFor(() => expect(screen.queryByText('Loading product…')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Proceed to Payment' }));
  await waitFor(() => expect(checkoutOrder).toHaveBeenCalled());
};

describe('StoreCartPage checkout preparation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.user = { id: 1, username: 'buyer' };
    localStorage.clear();
    saveCart([{ productId: 5, variantId: null, quantity: 1 }]);
    createOrder.mockResolvedValue({ data: { id: 15, total: '25.00', guest_token: 'guest-token' } });
    capturePaypal.mockResolvedValue({ data: { status: 'succeeded' } });
    quoteShipping.mockResolvedValue({ data: {
      status: 'ELIGIBLE', shipping_methods: [{
        id: 'standard', name: 'Standard', price: '5.00', currency: 'USD',
        estimate: '2–5 business days',
      }],
    } });
    // The address form renders this server catalog, not a hardcoded list.
    shippingDestinations.mockResolvedValue({ data: { countries: [
      {
        code: 'US', name: 'United States',
        regions: [{ code: 'CA', name: 'California' }],
      },
      {
        code: 'AU', name: 'Australia',
        regions: [{ code: 'NSW', name: 'New South Wales' }],
      },
      { code: 'MX', name: 'Mexico', regions: [{ code: 'AGU', name: 'Aguascalientes' }] },
    ], profiles_complete: true } });
    getProduct.mockResolvedValue({ data: { title: 'Poster', price: '20.00', currency: 'USD' } });
    checkoutOrder.mockResolvedValue({
      data: { paypal_order_id: 'PP-1', transaction_id: 9, amount: '20.00' },
    });
    config.mockResolvedValue({ data: { configured: true, client_id: 'cid', sandbox: true } });
  });

  it('shows the field-level reason when the order is rejected for a missing guest email', async () => {
    createOrder.mockRejectedValue({
      response: {
        status: 400,
        data: { guest_email: ['A valid email is required to check out as a guest.'] },
      },
    });

    renderCart();
    await waitFor(() => expect(screen.queryByText('Loading product…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Proceed to Payment' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent)
        .toMatch(/A valid email is required to check out as a guest\./);
    });
    expect(screen.getByRole('alert').textContent).not.toMatch(/could not be started/);
  });

  it('tells the shopper to sign in again when the order request is unauthorized', async () => {
    createOrder.mockRejectedValue({
      response: { status: 401, data: { detail: 'Authentication credentials were not provided.' } },
    });

    renderCart();
    await waitFor(() => expect(screen.queryByText('Loading product…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Proceed to Payment' }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/session expired/i);
    });
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
  });

  it('shows a loading placeholder and a busy label while the PayPal buttons are being prepared', async () => {
    const pending = deferred();
    renderButtons = () => pending.promise;
    loadPayPalScript.mockResolvedValue({
      Buttons: (callbacks) => { paypalCallbacks = callbacks; return { render: renderButtons }; },
    });

    const { container } = renderCart();
    await startCheckout();

    // The shopper gets an explanation instead of a blank panel...
    await waitFor(() => {
      expect(screen.getByText('Loading secure payment options…')).toBeTruthy();
    });
    // ...and the button keeps saying what is happening.
    expect(screen.getByText('Preparing payment')).toBeTruthy();
    expect(screen.queryByText('Proceed to Payment')).toBeNull();

    // The mount point for the SDK exists even while the placeholder is up —
    // rendering the skeleton INSTEAD of the container would break the render.
    expect(container.querySelector('.store-paypal')).not.toBeNull();
  });

  it('drops the placeholder and re-enables Checkout once the buttons are on screen', async () => {
    renderButtons = () => Promise.resolve();
    loadPayPalScript.mockResolvedValue({
      Buttons: (callbacks) => { paypalCallbacks = callbacks; return { render: renderButtons }; },
    });

    renderCart();
    await startCheckout();

    await waitFor(() => {
      expect(screen.queryByText('Loading secure payment options…')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Proceed to Payment' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Proceed to Payment' }).disabled).toBe(false);
  });

  it('replaces the placeholder with the error message when the SDK fails to load', async () => {
    loadPayPalScript.mockRejectedValue(new Error('PayPal SDK failed to load'));

    renderCart();
    await startCheckout();

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/PayPal is unavailable/);
    });
    expect(screen.queryByText('Loading secure payment options…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Proceed to Payment' }).disabled).toBe(false);
  });

  it('requires an explicit confirmation before accepting a different PayPal delivery address', async () => {
    getProduct.mockResolvedValue({ data: { title: 'Print', price: '20.00', kind: 'physical' } });
    createOrder.mockResolvedValue({ data: {
      id: 15, total: '25.00', guest_token: 'guest-token',
    } });
    quoteShipping.mockResolvedValue({ data: {
      status: 'ELIGIBLE',
      shipping_methods: [{
        id: 'standard', name: 'Standard', price: '5.00', currency: 'USD',
        estimate: '2–5 business days',
      }],
    } });
    renderButtons = () => Promise.resolve();
    loadPayPalScript.mockResolvedValue({
      Buttons: (callbacks) => { paypalCallbacks = callbacks; return { render: renderButtons }; },
    });

    checkoutOrder.mockResolvedValue({ data: { paypal_order_id: 'PP-1', transaction_id: 9 } });
    capturePaypal.mockRejectedValueOnce({ response: { data: {
      code: 'shipping_confirmation_required',
      error: 'Confirm the final shipping address shown by the payment provider.',
      shipping_address: {
        first_name: 'Ada', last_name: 'Lovelace', address1: '2 New St', address2: '',
        city: 'Oakland', region: 'CA', zip: '94612', country: 'US',
      },
    } } });

    renderCart();
    await waitFor(() => expect(screen.getByText('Print')).toBeTruthy());
    // The shipping form only appears once the shopper opts into shipping.
    fireEvent.click(screen.getByRole('button', { name: 'Continue to shipping address' }));
    // Only destinations active in the backend Printify policy are offered.
    expect(screen.getByRole('option', { name: 'Australia (AU)' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /United Kingdom/ })).toBeNull();
    // Required labels carry a trailing "*" marker, hence the regex matchers.
    fireEvent.change(screen.getByLabelText(/^First name/), { target: { value: 'Ada' } });
    fireEvent.change(screen.getByLabelText(/^Last name/), { target: { value: 'Lovelace' } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'ada@example.test' } });
    fireEvent.change(screen.getByLabelText(/^Phone number/), { target: { value: '555-0100' } });
    fireEvent.change(screen.getByLabelText(/^Address line 1/), { target: { value: '1 Main St' } });
    fireEvent.change(screen.getByLabelText(/^City/), { target: { value: 'Oakland' } });
    fireEvent.change(screen.getByLabelText(/^State \/ Province \/ Region/), { target: { value: 'CA' } });
    fireEvent.change(screen.getByLabelText(/^Postal \/ ZIP code/), { target: { value: '94612' } });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Calculate & choose shipping' }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Calculate & choose shipping' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /Standard/ })).toBeTruthy());
    // Each method shows the delivery window beside its price (and the
    // selected-method summary repeats it).
    expect(screen.getAllByText('2–5 business days').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('radio', { name: /Standard/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Proceed to Payment' }));
    await waitFor(() => expect(checkoutOrder).toHaveBeenCalled());
    await waitFor(() => expect(paypalCallbacks).toBeTruthy());

    await paypalCallbacks.onApprove({ orderID: 'PP-1' });
    await waitFor(() => expect(screen.getByText('Confirm the final delivery address')).toBeTruthy());
    expect(capturePaypal).toHaveBeenCalledWith(9, 'PP-1', 'guest-token', false);
    expect(screen.getByLabelText('Confirm payment provider shipping address')
      .querySelector('address').textContent).toContain('2 New St');

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm address and continue' }));
    // The confirmation retries the capture on the SAME PayPal order with
    // the address confirmed — no second order, no second transaction.
    await waitFor(() => expect(capturePaypal).toHaveBeenLastCalledWith(9, 'PP-1', 'guest-token', true));
    expect(checkoutOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText('Your cart is empty')).toBeTruthy());
  });

  it('shows a country-specific international customs caution', async () => {
    getProduct.mockResolvedValue({ data: {
      title: 'Print', price: '20.00', kind: 'physical', printify_product_id: 'p1',
    } });
    renderCart();
    await waitFor(() => expect(screen.getByText('Print')).toBeTruthy());
    expect(screen.getByRole('list', { name: 'Checkout progress' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to shipping address' }));

    const country = screen.getByLabelText(/^Country/);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Mexico (MX)' })).toBeTruthy();
      expect(country.disabled).toBe(false);
    });
    fireEvent.change(country, { target: { value: 'MX' } });

    expect(screen.getByText(/Mexico.*international delivery/i)).toBeTruthy();
    expect(screen.getByText(/Mexican customs may assess VAT \(IVA\)/i)).toBeTruthy();
    expect(screen.getByLabelText(/^State \/ Province \/ Region/).tagName).toBe('SELECT');
    expect(screen.getByRole('option', { name: 'AGU — Aguascalientes' })).toBeTruthy();
  });

  it('lets a guest pay an unpaid order from the link in their email', async () => {
    authState.user = null;
    renderButtons = () => Promise.resolve();
    loadPayPalScript.mockResolvedValue({
      Buttons: (callbacks) => { paypalCallbacks = callbacks; return { render: renderButtons }; },
    });
    getOrder.mockResolvedValue({ data: {
      id: 15,
      status: 'pending',
      total: '20.00',
      items: [{ product: 5, variant: null, quantity: 1 }],
    } });

    renderCartAt('/store/cart?resume_order=15&token=signed-tok');

    // The order read and the payment both carry the guest's signed token.
    await waitFor(() => expect(getOrder).toHaveBeenCalledWith('15', 'signed-tok'));
    await waitFor(() => expect(screen.getByText('Resume payment · Order #15')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Resume payment' }));

    await waitFor(() => expect(checkoutOrder).toHaveBeenCalledWith(
      15, 'paypal', 'signed-tok', false,
    ));
  });

  it('names the unpaid orders that block checkout and cancels one in place', async () => {
    createOrder.mockRejectedValue({
      response: { status: 429, data: {
        code: 'too_many_pending_orders',
        detail: 'You already have several unpaid orders. Pay or cancel them before starting another.',
        pending_orders: [{ id: 12, total: '63.05', created_at: null }],
      } },
    });
    cancelOrder.mockResolvedValue({ data: { status: 'cancelled' } });

    renderCart();
    await waitFor(() => expect(screen.queryByText('Loading product…')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Proceed to Payment' }));

    // The message says "pay or cancel" — the list makes the cancel reachable
    // where the shopper stands, instead of in a screen they may not know.
    await waitFor(() => expect(screen.getByText('Order #12')).toBeTruthy());
    expect(screen.getByRole('group', { name: 'Unpaid orders blocking checkout' }).textContent)
      .toMatch(/unpaid order is still holding/i);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel and retry' }));

    await waitFor(() => expect(cancelOrder).toHaveBeenCalledWith(12, ''));
    // Retrying is a real second attempt, with the slot the cancel freed.
    await waitFor(() => expect(createOrder).toHaveBeenCalledTimes(2));
  });

  it('names a timed-out SDK load and lets the shopper try again', async () => {
    const timeout = new Error('PayPal SDK timed out');
    timeout.code = 'timeout';
    loadPayPalScript.mockRejectedValue(timeout);

    renderCart();
    await startCheckout();

    // "PayPal is unavailable" would be wrong — the deadline is what expired,
    // and the fix is a retry, not giving up on PayPal.
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/took too long/);
    });
    expect(screen.queryByText('Loading secure payment options…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Proceed to Payment' }).disabled).toBe(false);
  });
});
