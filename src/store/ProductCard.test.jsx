// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const listFavorites = vi.fn();
const addFavorite = vi.fn();
let mockUser = null;

vi.mock('./storeService', () => ({
  storeService: {
    listFavorites: (...args) => listFavorites(...args),
    addFavorite: (...args) => addFavorite(...args),
    removeFavorite: vi.fn(),
  },
}));

vi.mock('./useAuthStore', () => ({
  useAuthStore: (selector) => selector({ user: mockUser }),
}));

import ProductCard from './ProductCard';

const PRODUCT = {
  id: 5,
  slug: 'poster',
  title: 'Poster',
  price: '20.00',
  currency: 'USD',
  stock: 10,
  image_url: 'https://example.test/a.png',
  gallery: [],
  variants: [],
  review_count: 0,
  avg_rating: 0,
  created_at: new Date().toISOString(),
};

const renderCard = (product = PRODUCT) => render(
  <MemoryRouter>
    <ul><ProductCard product={product} /></ul>
  </MemoryRouter>,
);

describe('ProductCard', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUser = null;
    listFavorites.mockReset().mockResolvedValue({ data: [] });
    addFavorite.mockReset();
  });

  it('keeps the favorite control outside the product link', () => {
    renderCard();

    const link = screen.getByRole('link', { name: 'View Poster' });
    const favorite = screen.getByRole('button', { name: 'Save to favorites' });

    expect(link.contains(favorite)).toBe(false);
    expect(link.getAttribute('href')).toBe('/store/products/poster');
  });

  it('falls back to a placeholder when the cover image fails', async () => {
    const { container } = renderCard();

    fireEvent.error(screen.getByAltText('Poster'));

    await waitFor(() => {
      expect(container.querySelector('.store-card__img--empty')).toBeTruthy();
    });
  });

  it('links the seller to their storefront from the card', () => {
    renderCard({ ...PRODUCT, seller_username: 'atelier-rose' });

    const seller = screen.getByRole('link', { name: 'by @atelier-rose' });
    expect(seller.getAttribute('href')).toBe('/store/sellers/atelier-rose');
    expect(screen.getByRole('link', { name: 'View Poster' }).contains(seller)).toBe(false);
  });

  it('omits the seller line when the product has no seller username', () => {
    renderCard();

    expect(screen.queryByText(/^by @/)).toBeNull();
  });

  it('queues the favorite when a signed-out visitor clicks the heart', () => {
    renderCard();

    fireEvent.click(screen.getByRole('button', { name: 'Save to favorites' }));

    const queued = JSON.parse(window.localStorage.getItem('atelnyo.store.pending-favorite.v1'));
    expect(queued.productId).toBe(5);
    expect(addFavorite).not.toHaveBeenCalled();
  });

  it('finishes the queued save once the shopper is signed in', async () => {
    window.localStorage.setItem(
      'atelnyo.store.pending-favorite.v1',
      JSON.stringify({ productId: 5, at: Date.now() }),
    );
    mockUser = { id: 1 };
    addFavorite.mockResolvedValue({ data: { id: 77 } });

    renderCard();

    expect(await screen.findByRole('button', { name: 'Remove from favorites' })).toBeTruthy();
    expect(addFavorite).toHaveBeenCalledWith(5);
    // The lookup is skipped: the queue already proved the intent.
    expect(listFavorites).not.toHaveBeenCalled();
  });

  it('shows the discount percentage and the low-stock warning', () => {
    renderCard({ ...PRODUCT, price: '20.00', compare_at_price: '25.00', stock: 3 });

    expect(screen.getByText('-20%')).toBeTruthy();
    expect(screen.getByText('Only 3 left')).toBeTruthy();
  });

  it('shows the option count instead of stock for variant products', () => {
    renderCard({
      ...PRODUCT,
      stock: 2,
      variants: [{ id: 1, name: 'S' }, { id: 2, name: 'M' }],
    });

    expect(screen.getByText('2 options available')).toBeTruthy();
    expect(screen.queryByText(/Only 2 left/)).toBeNull();
  });

  it('disables add-to-cart for an out-of-stock product', () => {
    renderCard({ ...PRODUCT, stock: 0 });

    const button = screen.getByRole('button', { name: 'Unavailable' });
    expect(button.disabled).toBe(true);
  });
});
