// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import StoreManagePage from './StoreManagePage';
import { useAuthStore } from './useAuthStore';
import { SHEETS } from '../routes/sheets';

let storeOnly = false;
let allowStudio = true;
vi.mock('../services/platformMode', () => ({
  platformModeState: () => ({
    mode: storeOnly ? 'store_only' : 'full',
    reopenTarget: '',
    allowStudio,
  }),
  subscribeToPlatformMode: () => () => {},
}));

const renderAt = () =>
  render(
    <MemoryRouter initialEntries={['/store/manage']}>
      <Routes>
        <Route path="/store/manage" element={<StoreManagePage />} />
        <Route path="/store" element={<p>STORE HOME</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe('StoreManagePage', () => {
  beforeEach(() => {
    storeOnly = false;
    allowStudio = true;
  });

  it('sends a shopper back to the Store', () => {
    useAuthStore.setState({ user: { id: 3, username: 'buyer' }, loading: false });

    renderAt();

    expect(screen.getByText('STORE HOME')).toBeTruthy();
    expect(screen.queryByText('Manage the Store')).toBeNull();
  });

  it('gives staff the products and the access switch, and nothing else', () => {
    storeOnly = true;
    useAuthStore.setState({ user: { id: 1, username: 'owner', is_staff: true }, loading: false });

    renderAt();

    const products = screen.getByRole('link', { name: /Products/ });
    expect(products.getAttribute('href')).toBe('/studio/products');

    const access = screen.getByRole('link', { name: /Platform access/ });
    expect(access.getAttribute('href')).toBe(SHEETS.ADMIN_DASHBOARD);

    // Only those two doors: a dead dashboard card would look broken here.
    expect(screen.getAllByRole('link')).toHaveLength(3); // + back to the Store
  });

  it('drops the products card when Studio is closed in Store-only mode', () => {
    storeOnly = true;
    allowStudio = false;
    useAuthStore.setState({ user: { id: 1, username: 'owner', is_staff: true }, loading: false });

    renderAt();

    // /studio/products would redirect straight back to /store, so the door
    // must be gone rather than look broken.
    expect(screen.queryByRole('link', { name: /Products/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Platform access/ })).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2); // + back to the Store
  });

  it('says the platform is Store-only when it is', () => {
    storeOnly = true;
    useAuthStore.setState({ user: { id: 1, username: 'owner', is_superuser: true }, loading: false });

    renderAt();

    expect(screen.getByText(/running as a Store-only shop/)).toBeTruthy();
  });

  it('says the platform is open when it is', () => {
    storeOnly = false;
    useAuthStore.setState({ user: { id: 1, username: 'owner', is_staff: true }, loading: false });

    renderAt();

    expect(screen.getByText(/The platform is open/)).toBeTruthy();
  });
});
