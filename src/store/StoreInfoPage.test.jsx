// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import StoreInfoPage from './StoreInfoPage';
import StoreTrustStrip from './StoreTrustStrip';

const renderPage = (page) =>
  render(
    <HelmetProvider>
      <MemoryRouter>
        <StoreInfoPage page={page} />
      </MemoryRouter>
    </HelmetProvider>,
  );

describe('StoreInfoPage', () => {
  it('renders the About page with the trust reasons and links', () => {
    renderPage('about');

    expect(screen.getByRole('heading', { name: 'About Atelnyo Store' })).toBeTruthy();
    expect(screen.getByText(/Independent creators design the products/)).toBeTruthy();
    expect(screen.getByText(/Atelnyo never stores your full card number/)).toBeTruthy();
    const faq = screen.getByRole('link', { name: 'Read the FAQ' });
    expect(faq.getAttribute('href')).toBe('/store/faq');
  });

  it('renders the FAQ page with questions and support link', () => {
    renderPage('faq');

    expect(screen.getByRole('heading', { name: 'Frequently asked questions' })).toBeTruthy();
    expect(screen.getByText('How do I pay?')).toBeTruthy();
    expect(screen.getByText('How do I track my order?')).toBeTruthy();
  });

  it('renders the Shipping & returns page', () => {
    renderPage('shipping');

    expect(screen.getByRole('heading', { name: 'Shipping & returns' })).toBeTruthy();
    expect(screen.getByText('Physical products')).toBeTruthy();
    expect(screen.getByText('Digital products')).toBeTruthy();
    expect(screen.getByText('Cancellations')).toBeTruthy();
  });
});

describe('StoreTrustStrip', () => {
  it('links each trust point to its explanation page', () => {
    render(
      <MemoryRouter>
        <StoreTrustStrip />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Secure checkout/ }).getAttribute('href')).toBe('/store/about');
    expect(screen.getByRole('link', { name: /Tracked delivery/ }).getAttribute('href')).toBe('/store/shipping-returns');
    expect(screen.getByRole('link', { name: /Real buyer reviews/ }).getAttribute('href')).toBe('/store/faq');
    expect(screen.getByRole('link', { name: /Human support/ }).getAttribute('href')).toBe('/contact');
  });
});
