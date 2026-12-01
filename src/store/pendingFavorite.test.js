// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rememberPendingFavorite, consumePendingFavorite } from './pendingFavorite';

const KEY = 'atelnyo.store.pending-favorite.v1';

describe('pending favorite intent', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('consumes the queued product exactly once', () => {
    rememberPendingFavorite(12);

    expect(consumePendingFavorite(12)).toBe(true);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(consumePendingFavorite(12)).toBe(false);
  });

  it('leaves the intent for a different product untouched', () => {
    rememberPendingFavorite(12);

    expect(consumePendingFavorite(99)).toBe(false);
    expect(window.localStorage.getItem(KEY)).not.toBeNull();
    expect(consumePendingFavorite(12)).toBe(true);
  });

  it('drops an intent older than 30 minutes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    rememberPendingFavorite(12);

    vi.setSystemTime(new Date('2026-01-01T00:31:00Z'));
    expect(consumePendingFavorite(12)).toBe(false);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
