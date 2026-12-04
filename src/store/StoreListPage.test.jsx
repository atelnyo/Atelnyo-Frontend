// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const listCategories = vi.fn();
const listProducts = vi.fn();
const listNewArrivals = vi.fn();
const catalogVersion = vi.fn();

vi.mock('./storeService', () => ({
  storeService: {
    listCategories: (...args) => listCategories(...args),
    listProducts: (...args) => listProducts(...args),
    listNewArrivals: (...args) => listNewArrivals(...args),
    catalogVersion: (...args) => catalogVersion(...args),
  },
}));

import StoreListPage from './StoreListPage';
import { clearCatalog } from './catalogCache';
import { clearRecentlyViewed, loadRecentlyViewed, recordRecentlyViewed } from './recentlyViewed';

const renderAt = (path) =>
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/store" element={<StoreListPage />} />
          <Route path="/store/categories/:categorySlug" element={<StoreListPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );

describe('StoreListPage', () => {
  beforeEach(() => {
    listCategories.mockReset();
    listProducts.mockReset();
    listNewArrivals.mockReset();
    catalogVersion.mockReset();
    // Most tests are about the grid; the rail defaults to empty so it never
    // bleeds into their assertions.
    listNewArrivals.mockResolvedValue({ data: [] });
    catalogVersion.mockResolvedValue({ data: { version: '1:seed' } });
    clearRecentlyViewed();
    // The listing cache is module-level: without this, a snapshot written by
    // one test is replayed in the next (same query key) and masks a failure.
    clearCatalog();
  });

  it('shows recently viewed products on the store home and clears them', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({ data: [] });
    recordRecentlyViewed({
      id: 9, slug: 'recent-kit', title: 'Recent Kit', price: '5.00', currency: 'USD',
    });

    renderAt('/store');

    expect(await screen.findByText('Recently viewed')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'View Recent Kit' });
    expect(link.getAttribute('href')).toBe('/store/products/recent-kit');

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('Recently viewed')).toBeNull();
    expect(loadRecentlyViewed()).toEqual([]);
  });

  it('retries a failed product load', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: [{ id: 1, slug: 'poster', title: 'Poster', price: '10.00' }] });

    renderAt('/store');
    expect(await screen.findByText('Products could not be loaded. Please try again later.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Poster')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledTimes(2);
  });

  it('offers to clear active filters when nothing matches', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({ data: [] });

    renderAt('/store?q=zzz&kind=digital');
    expect(await screen.findByText('No products found.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(listProducts).toHaveBeenLastCalledWith({ kind: 'digital' }));
    expect(screen.getByRole('button', { name: 'Clear type filter' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear type filter' }));
    await waitFor(() => expect(listProducts).toHaveBeenLastCalledWith(undefined));
  });

  it('filters by product type and sends it to the backend', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({
      data: [{ id: 1, slug: 'poster', title: 'Poster', price: '10.00', kind: 'digital' }],
    });

    renderAt('/store?kind=digital');

    expect(await screen.findByText('Poster')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledWith({ kind: 'digital' });
    const type = screen.getByRole('combobox', { name: 'Type' });
    expect(type.value).toBe('digital');

    fireEvent.change(type, { target: { value: 'physical' } });
    await waitFor(() => expect(listProducts).toHaveBeenLastCalledWith({ kind: 'physical' }));
  });

  it('searches from the toolbar and clears the query', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({
      data: [{ id: 1, slug: 'poster', title: 'Poster', price: '10.00' }],
    });

    renderAt('/store');

    const input = await screen.findByRole('searchbox', { name: 'Search products' });
    fireEvent.change(input, { target: { value: 'poster' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(listProducts).toHaveBeenLastCalledWith({ q: 'poster' }));
    expect(await screen.findByRole('searchbox', { name: 'Search products' })).toHaveValue('poster');
    expect(screen.getByText('Results for "poster"')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(listProducts).toHaveBeenLastCalledWith(undefined));
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('shows a not-found state for an unknown category slug', async () => {
    listCategories.mockResolvedValue({ data: [{ id: 1, slug: 'design' }] });

    renderAt('/store/categories/no-such-category');

    expect(await screen.findByText('Category not found')).toBeTruthy();
    expect(listProducts).not.toHaveBeenCalled();
  });

  it('lists only the products of a known category, filtered by category_id', async () => {
    listCategories.mockResolvedValue({ data: [{ id: 7, slug: 'design', name: 'Design' }] });
    listProducts.mockResolvedValue({
      data: [{ id: 3, slug: 'logo-kit', title: 'Logo Kit', price: '12.00', currency: 'USD' }],
    });

    renderAt('/store/categories/design');

    expect(await screen.findByText('Logo Kit')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledWith({ category_id: 7 });
    expect(listCategories).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Design');
  });

  it('shows a category bar that links to each category', async () => {
    listCategories.mockResolvedValue({
      data: [{ id: 7, slug: 'design', name: 'Design' }, { id: 8, slug: 'music', name: 'Music' }],
    });
    listProducts.mockResolvedValue({ data: [] });

    renderAt('/store');

    const nav = await screen.findByRole('navigation', { name: 'Categories' });
    expect(nav.querySelector('a[href="/store/categories/design"]').textContent).toBe('Design');
    expect(nav.querySelector('a[href="/store/categories/music"]')).toBeTruthy();
  });

  it('hides empty categories but keeps the open one visible', async () => {
    listCategories.mockResolvedValue({
      data: [
        { id: 7, slug: 'design', name: 'Design', product_count: 3 },
        { id: 8, slug: 'r', name: 'R', product_count: 0 },
        { id: 9, slug: 'empty', name: 'Empty', product_count: 0 },
      ],
    });
    listProducts.mockResolvedValue({ data: [] });

    renderAt('/store/categories/empty');

    const nav = await screen.findByRole('navigation', { name: 'Categories' });
    // An empty aisle is not a door...
    expect(nav.querySelector('a[href="/store/categories/r"]')).toBeNull();
    // ...except the one currently open, so the active filter never disappears.
    expect(nav.querySelector('a[href="/store/categories/empty"]')).toBeTruthy();
    const design = nav.querySelector('a[href="/store/categories/design"]');
    expect(design).toBeTruthy();
    expect(design.textContent).toContain('3');
  });

  it('sends the chosen sort order to the backend', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({ data: { count: 1, next: null, results: [{ id: 1, title: 'A', price: '1.00' }] } });

    renderAt('/store?ordering=price');

    expect(await screen.findByText('A')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledWith({ ordering: 'price' });
    expect(screen.getByRole('combobox', { name: /sort by/i }).value).toBe('price');
    expect(screen.getByText('1 products')).toBeTruthy();
  });

  it('ignores an unknown sort value', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({ data: [{ id: 1, title: 'A', price: '1.00' }] });

    renderAt('/store?ordering=drop_table');

    expect(await screen.findByText('A')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledWith(undefined);
  });

  it('shows next-page control when the backend reports a next page', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({
      data: { count: 25, next: 'https://api/x/?page=2', results: [{ id: 1, title: 'A', price: '1.00' }] },
    });

    renderAt('/store');

    expect(await screen.findByText('A')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
  });

  it('revalidates when the tab regains focus, so a new product shows up', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValueOnce({ data: [] });

    renderAt('/store');
    expect(await screen.findByText('No products found.')).toBeTruthy();

    // The seller publishes while this tab sits on the Store grid.
    listProducts.mockResolvedValue({
      data: [{ id: 2, slug: 'new-drop', title: 'New Drop', price: '12.00' }],
    });
    act(() => { window.dispatchEvent(new Event('focus')); });

    expect(await screen.findByText('New Drop')).toBeTruthy();
  });

  it('polls only the tiny version probe, and refetches when it moves', async () => {
    vi.useFakeTimers();
    try {
      listCategories.mockResolvedValue({ data: [] });
      listProducts.mockResolvedValue({
        data: [{ id: 1, slug: 'poster', title: 'Poster', price: '10.00' }],
      });

      renderAt('/store');
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(listProducts).toHaveBeenCalledTimes(1);

      // Nothing published: the open grid spends one ~60-byte probe, not a page.
      await act(async () => { await vi.advanceTimersByTimeAsync(45 * 1000); });
      expect(listProducts).toHaveBeenCalledTimes(1);
      expect(catalogVersion.mock.calls.length).toBeGreaterThanOrEqual(2);

      // A publish moves the version → the grid refetches, cache-busted.
      catalogVersion.mockResolvedValue({ data: { version: '2:publish' } });
      listProducts.mockResolvedValue({
        data: [{ id: 2, slug: 'new-drop', title: 'New Drop', price: '12.00' }],
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(45 * 1000); });

      expect(listProducts).toHaveBeenLastCalledWith({ _v: '2:publish' });
      expect(screen.getByText('New Drop')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('revalidates when another tab announces a published product', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValueOnce({ data: [] });

    renderAt('/store');
    expect(await screen.findByText('No products found.')).toBeTruthy();

    listProducts.mockResolvedValue({
      data: [{ id: 3, slug: 'fresh-tee', title: 'Fresh Tee', price: '19.00' }],
    });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'atelnyo:store-catalog-changed', newValue: '1',
      }));
    });

    expect(await screen.findByText('Fresh Tee')).toBeTruthy();
  });

  it('shows the newest products in a New arrivals rail on the home page', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({
      data: [{ id: 1, slug: 'poster', title: 'Poster', price: '10.00' }],
    });
    listNewArrivals.mockResolvedValue({
      data: [{ id: 2, slug: 'fresh-tee', title: 'Fresh Tee', price: '19.00' }],
    });

    renderAt('/store');

    const heading = await screen.findByRole('heading', { name: 'New arrivals' });
    expect(listNewArrivals).toHaveBeenCalledWith(8);
    const rail = heading.closest('section');
    expect(rail.querySelector('a[href="/store/products/fresh-tee"]')).toBeTruthy();
    // The feed behind the rail is one click away from the shelf itself.
    const feed = rail.querySelector('a[href$="/store/feed.xml"]');
    expect(feed).toBeTruthy();
    expect(feed.getAttribute('type')).toBe('application/rss+xml');
  });

  it('keeps the New arrivals rail off filtered and paginated listings', async () => {
    listCategories.mockResolvedValue({ data: [{ id: 7, slug: 'design', name: 'Design' }] });
    listProducts.mockResolvedValue({ data: [] });
    listNewArrivals.mockResolvedValue({
      data: [{ id: 2, slug: 'fresh-tee', title: 'Fresh Tee', price: '19.00' }],
    });

    renderAt('/store?q=tee');

    expect(await screen.findByText('No products found.')).toBeTruthy();
    // A search answers a different question than "what is new".
    expect(screen.queryByText('New arrivals')).toBeNull();
    expect(listNewArrivals).not.toHaveBeenCalled();
  });

  it('requests the page from the URL and disables Next on the last page', async () => {
    listCategories.mockResolvedValue({ data: [] });
    listProducts.mockResolvedValue({
      data: { count: 25, next: null, previous: 'x', results: [{ id: 2, title: 'B', price: '1.00' }] },
    });

    renderAt('/store?page=2');

    expect(await screen.findByText('B')).toBeTruthy();
    expect(listProducts).toHaveBeenCalledWith({ page: 2 });
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(false);
  });
});
