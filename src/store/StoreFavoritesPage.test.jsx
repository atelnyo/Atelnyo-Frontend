// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StoreFavoritesPage from './StoreFavoritesPage';
import { useAuthStore } from './useAuthStore';

const listFavorites = vi.fn();
const removeFavorite = vi.fn();
const addFavorite = vi.fn();

vi.mock('./storeService', () => ({
  storeService: {
    listFavorites: (...args) => listFavorites(...args),
    removeFavorite: (...args) => removeFavorite(...args),
    addFavorite: (...args) => addFavorite(...args),
  },
}));

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/store/favorites']}>
      <StoreFavoritesPage />
    </MemoryRouter>,
  );

describe('StoreFavoritesPage', () => {
  beforeEach(() => {
    listFavorites.mockReset();
    listFavorites.mockResolvedValue({ data: { results: [] } });
    removeFavorite.mockReset().mockResolvedValue({ data: {} });
    addFavorite.mockReset();
    useAuthStore.setState({
      user: { id: 1, username: 'amy', email: 'amy@example.com' },
      loading: false,
    });
  });

  it('shows product-shaped skeletons while favorites load', () => {
    listFavorites.mockImplementation(() => new Promise(() => {}));

    const { container } = renderPage();

    expect(screen.getByText('Loading favorites…')).toBeTruthy();
    expect(container.querySelectorAll('.store-favorites--skeleton li')).toHaveLength(4);
    expect(container.querySelectorAll('.store-skeleton-bar')).toHaveLength(4);
  });

  it('renders saved products as cards with image and price', async () => {
    listFavorites.mockResolvedValue({
      data: {
        results: [{
          id: 11,
          product: 7,
          product_slug: 'poster',
          product_title: 'Poster',
          product_detail: {
            id: 7,
            slug: 'poster',
            title: 'Poster',
            price: '20.00',
            currency: 'USD',
            image_url: 'https://example.test/poster.png',
            review_count: 0,
            avg_rating: 0,
          },
        }],
      },
    });

    renderPage();

    const link = await screen.findByRole('link', { name: 'View Poster' });
    expect(link.getAttribute('href')).toBe('/store/products/poster');
    expect(screen.getByText('$20.00')).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('src')).toBe('https://example.test/poster.png');
    expect(screen.queryByText('Loading favorites…')).toBeNull();
  });

  it('removes a saved product and drops its card', async () => {
    listFavorites.mockResolvedValue({
      data: {
        results: [{
          id: 11,
          product: 7,
          product_slug: 'poster',
          product_title: 'Poster',
          product_detail: {
            id: 7, slug: 'poster', title: 'Poster', price: '20.00', currency: 'USD', image_url: '',
          },
        }],
      },
    });

    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove from favorites' }));
    await waitFor(() => expect(removeFavorite).toHaveBeenCalledWith(11));
    expect(await screen.findByText('You have no saved products yet.')).toBeTruthy();
  });

  it('asks signed-out visitors to sign in', () => {
    useAuthStore.setState({ user: null, loading: false });

    renderPage();

    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href'))
      .toBe('/store/login?next=/store/favorites');
    expect(listFavorites).not.toHaveBeenCalled();
  });
});
