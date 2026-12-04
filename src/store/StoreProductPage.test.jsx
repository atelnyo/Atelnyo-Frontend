// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const getProduct = vi.fn();
const listOrders = vi.fn();
const createReview = vi.fn();
const listReviews = vi.fn();
const listFavorites = vi.fn();
const listRelated = vi.fn();
const addFavorite = vi.fn();
const removeFavorite = vi.fn();
const trackRailEvent = vi.fn();
const trackRailImpressions = vi.fn();
let mockUser = null;

vi.mock('./storeService', () => ({
  storeService: {
    getProduct: (...args) => getProduct(...args),
    listOrders: (...args) => listOrders(...args),
    createReview: (...args) => createReview(...args),
    listReviews: (...args) => listReviews(...args),
    listFavorites: (...args) => listFavorites(...args),
    listRelated: (...args) => listRelated(...args),
    addFavorite: (...args) => addFavorite(...args),
    removeFavorite: (...args) => removeFavorite(...args),
    trackRailEvent: (...args) => trackRailEvent(...args),
    trackRailImpressions: (...args) => trackRailImpressions(...args),
  },
}));

vi.mock('./useAuthStore', () => ({
  useAuthStore: (selector) => selector({ user: mockUser }),
}));

import StoreProductPage from './StoreProductPage';
import { loadCart, CART_STORAGE_KEY } from './cart';
import { loadRecentlyViewed } from './recentlyViewed';

const product = {
  id: 5,
  slug: 'poster',
  title: 'Poster',
  price: '20.00',
  currency: 'USD',
  stock: 10,
  image_url: 'https://example.test/a.png',
  gallery: [],
  description: `<p>${'Lorem ipsum dolor sit amet. '.repeat(20)}</p>`,
  variants: [
    { id: 50, name: 'Small', price: '18.00', stock: 3 },
    { id: 51, name: 'Large', price: '25.00', stock: 0 },
  ],
  review_count: 0,
  avg_rating: 0,
};

const renderPage = () =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/store/products/poster']}>
        <Routes>
          {/* Literal route first: a rail click navigates to the related
              product, and these tests only care about the event. */}
          <Route path="/store/products/tee" element={<p>TEE PAGE</p>} />
          <Route path="/store/products/:slug" element={<StoreProductPage />} />
          <Route path="/store/cart" element={<p>CART PAGE</p>} />
          <Route path="/store/login" element={<p>LOGIN PAGE</p>} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );

describe('StoreProductPage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUser = null;
    getProduct.mockReset().mockResolvedValue({ data: product });
    listOrders.mockReset().mockResolvedValue({ data: [] });
    createReview.mockReset().mockResolvedValue({ data: { id: 1 } });
    listReviews.mockReset().mockResolvedValue({ data: { results: [] } });
    listFavorites.mockReset().mockResolvedValue({ data: [] });
    listRelated.mockReset().mockResolvedValue({ data: [] });
    addFavorite.mockReset();
    removeFavorite.mockReset();
    trackRailEvent.mockReset();
    trackRailImpressions.mockReset();
  });

  it('retries when the product request fails', async () => {
    getProduct
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: product });

    renderPage();
    expect(await screen.findByText('This product could not be loaded.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Add to cart' })).toBeTruthy();
    expect(getProduct).toHaveBeenCalledTimes(2);
  });

  it('records the viewed product in the local recently-viewed history', async () => {
    renderPage();
    await screen.findByRole('button', { name: 'Add to cart' });

    expect(loadRecentlyViewed()).toHaveLength(1);
    expect(loadRecentlyViewed()[0]).toMatchObject({
      id: 5,
      slug: 'poster',
      title: 'Poster',
      price: '20.00',
    });
  });

  it('adds the selected variant and quantity to the cart', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Increase quantity' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));

    expect(loadCart()).toEqual([{ productId: 5, variantId: 50, quantity: 2 }]);
    expect(await screen.findByText('Added to cart.')).toBeTruthy();
  });

  it('Buy now adds the item and opens the cart', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Buy now' }));

    expect(loadCart()).toEqual([{ productId: 5, variantId: 50, quantity: 1 }]);
    expect(await screen.findByText('CART PAGE')).toBeTruthy();
  });

  it('disables buying when the selected variant is out of stock', async () => {
    renderPage();
    const select = await screen.findByLabelText('Variant');
    fireEvent.change(select, { target: { value: '51' } });

    expect(screen.getByRole('button', { name: 'Add to cart' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Buy now' }).disabled).toBe(true);
    expect(screen.getByText('Out of stock')).toBeTruthy();
  });

  it('caps the quantity at the variant stock', async () => {
    renderPage();
    const inc = await screen.findByRole('button', { name: 'Increase quantity' });
    for (let i = 0; i < 5; i += 1) fireEvent.click(inc);

    expect(screen.getByText('3')).toBeTruthy();
    expect(inc.disabled).toBe(true);
  });

  it('asks signed-out users to log in before saving a favorite', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Save to favorites' }));

    expect(await screen.findByText('LOGIN PAGE')).toBeTruthy();
    expect(addFavorite).not.toHaveBeenCalled();
    // The click is queued so signing in finishes it instead of losing it.
    const queued = JSON.parse(window.localStorage.getItem('atelnyo.store.pending-favorite.v1'));
    expect(queued.productId).toBe(5);
  });

  it('saves the queued favorite once the shopper is signed in', async () => {
    mockUser = { id: 1 };
    addFavorite.mockResolvedValue({ data: { id: 900, product: 5 } });
    window.localStorage.setItem(
      'atelnyo.store.pending-favorite.v1',
      JSON.stringify({ productId: 5, at: Date.now() }),
    );

    renderPage();

    expect(await screen.findByRole('button', { name: 'Saved' })).toBeTruthy();
    expect(addFavorite).toHaveBeenCalledWith(5);
    expect(listFavorites).not.toHaveBeenCalled();
  });

  it('saves and removes a favorite for signed-in users', async () => {
    mockUser = { id: 1 };
    addFavorite.mockResolvedValue({ data: { id: 900, product: 5 } });
    removeFavorite.mockResolvedValue({ data: {} });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Save to favorites' }));
    expect(await screen.findByRole('button', { name: 'Saved' })).toBeTruthy();
    expect(addFavorite).toHaveBeenCalledWith(5);

    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    await waitFor(() => expect(removeFavorite).toHaveBeenCalledWith(900));
    expect(await screen.findByRole('button', { name: 'Save to favorites' })).toBeTruthy();
  });

  it('shows related products with a link back to the Store', async () => {
    listRelated.mockResolvedValue({
      data: [{ ...product, id: 6, slug: 'tee', title: 'Tee', variants: [] }],
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'You may also like' })).toBeTruthy();
    expect(listRelated).toHaveBeenCalledWith(5);
    expect(screen.getByRole('link', { name: 'View Tee' }).getAttribute('href')).toBe('/store/products/tee');
    expect(screen.getByRole('link', { name: 'See all in Store' }).getAttribute('href')).toBe('/store');
  });

  it('reports rail impressions and clicks so the rail can be measured', async () => {
    listRelated.mockResolvedValue({
      data: [{ ...product, id: 6, slug: 'tee', title: 'Tee', variants: [] }],
    });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'You may also like' })).toBeTruthy();
    // The card was rendered → one impression, and the whole rail ships as ONE
    // batched request (eight separate POSTs per page view was the cost).
    await waitFor(() => expect(trackRailImpressions).toHaveBeenCalledWith([6]));
    expect(trackRailImpressions).toHaveBeenCalledTimes(1);
    expect(trackRailEvent).not.toHaveBeenCalledWith(6, 'impression');

    fireEvent.click(screen.getByRole('link', { name: 'View Tee' }));
    expect(trackRailEvent).toHaveBeenCalledWith(6, 'click');
  });

  it('sends the whole rail in one batched impression request', async () => {
    listRelated.mockResolvedValue({
      data: [
        { ...product, id: 6, slug: 'tee', title: 'Tee', variants: [] },
        { ...product, id: 7, slug: 'mug', title: 'Mug', variants: [] },
        { ...product, id: 8, slug: 'cap', title: 'Cap', variants: [] },
      ],
    });

    renderPage();

    await waitFor(() => expect(trackRailImpressions).toHaveBeenCalledTimes(1));
    expect(trackRailImpressions).toHaveBeenCalledWith([6, 7, 8]);
  });

  it('shows published reviews from other buyers', async () => {
    listReviews.mockResolvedValue({
      data: {
        results: [{
          id: 3,
          buyer: 2,
          buyer_username: 'mari',
          rating: 5,
          title: 'Solid',
          body: 'Exactly as described.',
          created_at: '2026-11-20T10:00:00Z',
        }],
      },
    });
    renderPage();

    expect(await screen.findByText('mari')).toBeTruthy();
    expect(screen.getByText('Solid')).toBeTruthy();
    expect(screen.getByText('Exactly as described.')).toBeTruthy();
    expect(listReviews).toHaveBeenCalledWith(5);
  });

  it('replaces the form with a note once the buyer has reviewed', async () => {
    mockUser = { id: 1 };
    listReviews.mockResolvedValue({
      data: [{ id: 4, buyer: 1, buyer_username: 'me', rating: 4, title: 'Good', body: '' }],
    });
    renderPage();

    expect(await screen.findByText('You already reviewed this product. Your review is shown above.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit review' })).toBeNull();
  });

  it('shortens a long description and expands it with Show more', async () => {
    renderPage();
    const toggle = await screen.findByRole('button', { name: 'Show more' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toBeTruthy();
  });
});
