// @vitest-environment jsdom
/**
 * ServiceStatusBanner — the only place the app tells the user that the
 * backend itself is down (as opposed to one page failing to load).
 */
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import ServiceStatusBanner from './ServiceStatusBanner';
import {
  reset,
  clearMaintenance,
  noteFailure,
  declareOutage,
  SERVICE_HEALTH_EVENT,
  FAILURE_THRESHOLD,
} from '../services/serviceHealth';

function openBreaker() {
  for (let i = 0; i < FAILURE_THRESHOLD; i++) {
    noteFailure(Object.assign(new Error('boom'), { response: { status: 500 } }));
  }
}

describe('ServiceStatusBanner', () => {
  beforeEach(() => {
    reset();
    clearMaintenance();
  });

  it('renders nothing while the API is healthy', () => {
    const { container } = render(<ServiceStatusBanner lang="en" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('appears when the breaker opens and offers a retry', () => {
    render(<ServiceStatusBanner lang="en" onRetry={() => {}} />);
    act(() => {
      openBreaker();
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByText(/not responding right now/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('speaks the interface language', () => {
    render(<ServiceStatusBanner lang="ht" onRetry={() => {}} />);
    act(() => {
      openBreaker();
    });
    expect(screen.getByText(/pa reponn kounye a/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /eseye/i })).toBeInTheDocument();
  });

  it('disappears when the recovery event arrives', () => {
    render(<ServiceStatusBanner lang="en" />);
    act(() => {
      openBreaker();
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent(SERVICE_HEALTH_EVENT, { detail: { down: false } }));
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows maintenance windows separately and can be dismissed', () => {
    render(<ServiceStatusBanner lang="en" />);
    act(() => {
      window.dispatchEvent(new CustomEvent('atelnyo:server:maintenance', { detail: { scope: 'read_only' } }));
    });
    expect(screen.getByText(/maintenance/i)).toBeInTheDocument();
    act(() => {
      screen.getByRole('button', { name: /dismiss/i }).click();
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('names the database when the server declares a DB outage', () => {
    render(<ServiceStatusBanner lang="ht" onRetry={() => {}} />);
    act(() => {
      declareOutage({ code: 'db_quota_exhausted', retryAfterSeconds: 600 });
    });
    // Not the generic "not responding" line — the cause is known.
    expect(screen.getByText(/pa disponib pou kounye a/i)).toBeInTheDocument();
    expect(screen.getByText(/bazdone/i)).toBeInTheDocument();
    expect(screen.queryByText(/pa reponn kounye a/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /eseye/i })).toBeInTheDocument();
  });

  it('calls the provided retry handler', () => {
    const onRetry = vi.fn();
    render(<ServiceStatusBanner lang="en" onRetry={onRetry} />);
    act(() => {
      openBreaker();
    });
    act(() => {
      screen.getByRole('button', { name: /try again/i }).click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
