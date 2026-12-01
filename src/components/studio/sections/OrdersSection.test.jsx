/**
 * OrdersSection — the Printify status on each order row.
 *
 * The row used to show only the store's own status ("Paid"), so an order
 * parked on-hold at Printify (the shop could not be charged for the print
 * cost) looked exactly like one printing normally. The status now rides next
 * to it, with the states that need the seller outranking the provider's own.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { vi, describe, it, expect } from 'vitest';
import OrdersSection from './OrdersSection';

const orders = [
  {
    id: 1200002,
    buyer_username: 'amy',
    status: 'paid',
    subtotal: '25.00',
    total: '29.50',
    created_at: '2026-11-30T10:00:00Z',
    items: [{ product_title: "Men's Fur and Leather Boots", quantity: 1, unit_price: '25.00' }],
    printify_fulfillment: [{
      status: 'on-hold',
      submission_status: 'production_pending',
      submission_id: 7,
      issue: 'Printify has this order on hold',
      shipments: [],
    }],
  },
  {
    id: 1200003,
    buyer_username: 'bob',
    status: 'fulfilled',
    subtotal: '10.00',
    total: '10.00',
    created_at: '2026-11-29T10:00:00Z',
    items: [],
    printify_fulfillment: [{
      status: 'fulfilled',
      submission_status: 'submitted',
      submission_id: 8,
      shipments: [],
    }],
  },
  {
    id: 1200004,
    buyer_username: 'cara',
    status: 'paid',
    subtotal: '12.00',
    total: '12.00',
    created_at: '2026-11-28T10:00:00Z',
    items: [],
    printify_fulfillment: [{
      status: 'pending',
      submission_status: 'production_rejected',
      submission_id: 9,
      issue: 'Printify returned an error (400). Variant not found',
      shipments: [],
    }],
  },
];

vi.mock('../../../hooks/useFetch', () => ({
  default: () => ({
    data: orders,
    loading: false,
    error: null,
    refetch: vi.fn(),
    updateLocal: vi.fn(),
  }),
}));

vi.mock('../../../services/api', () => ({
  default: { post: vi.fn(), patch: vi.fn() },
}));

const renderSection = (lang = 'en') => render(<OrdersSection lang={lang} t={{}} />);

describe('OrdersSection Printify status', () => {
  it('shows a live Printify status on each order row', () => {
    renderSection();

    expect(screen.getByText('Printify: on hold')).toBeInTheDocument();
    expect(screen.getByText('Printify: shipped')).toBeInTheDocument();
  });

  it('puts a submission that needs the seller above the provider status', () => {
    renderSection();

    // A rejected submission is the seller's problem even though Printify still
    // reports the order as queued.
    expect(screen.getByText('Printify: needs attention')).toBeInTheDocument();
    expect(screen.queryByText('Printify: queued')).toBeNull();
  });

  it('labels the status in the order language', () => {
    renderSection('ht');

    expect(screen.getByText('Printify: bloke')).toBeInTheDocument();
    expect(screen.getByText('Printify: voye')).toBeInTheDocument();
    expect(screen.getByText('Printify: bezwen atansyon')).toBeInTheDocument();
  });
});
