import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clearCatalog, readCatalog, rememberCatalog } from './catalogCache';

const snapshot = {
  items: [{ id: 1, slug: 'poster', title: 'Poster' }],
  count: 1,
  hasNext: false,
};

const FIVE_MINUTES = 5 * 60 * 1000;

describe('catalogCache', () => {
  beforeEach(() => {
    clearCatalog();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    clearCatalog();
    vi.useRealTimers();
  });

  it('returns the snapshot stored for the same query', () => {
    rememberCatalog('|q=|none||', snapshot);
    expect(readCatalog('|q=|none||')).toEqual(snapshot);
    expect(readCatalog('|q=socks|none||')).toBeNull();
  });

  it('expires a snapshot after five minutes', () => {
    rememberCatalog('k', snapshot);
    vi.setSystemTime(Date.now() + FIVE_MINUTES + 1);
    expect(readCatalog('k')).toBeNull();
  });

  it('drops the oldest query once the entry cap is reached', () => {
    for (let i = 0; i <= 16; i += 1) {
      rememberCatalog(`q${i}`, snapshot);
    }
    expect(readCatalog('q0')).toBeNull();
    expect(readCatalog('q1')).not.toBeNull();
    expect(readCatalog('q16')).not.toBeNull();
  });

  it('ignores a payload that is not a listing', () => {
    rememberCatalog('k', { count: 3 });
    expect(readCatalog('k')).toBeNull();
  });
});
