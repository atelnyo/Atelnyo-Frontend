import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  retryGet: vi.fn(),
}));

import api, { retryGet } from '../services/api';
import { storeService } from './storeService';

describe('storeService first-screen reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    retryGet.mockResolvedValue({ data: { results: [] } });
  });

  it('retries the product listing instead of showing an error on the first try', () => {
    storeService.listProducts({ page: 1 });

    expect(retryGet).toHaveBeenCalledWith(
      'marketplace/products/',
      { page: 1 },
      // A cold API wakes up with timeouts and 502/503/504; the shop's own
      // listing must retry them, and must not be answered by the global
      // breaker that unrelated reads tripped.
      expect.objectContaining({ retries: 2, skipServiceBreaker: true }),
    );
  });

  it('gives a product page the same retry path', () => {
    storeService.getProduct('blue-tote');

    expect(retryGet).toHaveBeenCalledWith(
      'marketplace/products/blue-tote/',
      undefined,
      expect.objectContaining({ retries: 2, skipServiceBreaker: true }),
    );
  });
});

describe('storeService.createOrder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    api.post.mockResolvedValue({ data: { id: 1 } });
  });

  it('sends the active interface language with the order', async () => {
    localStorage.setItem('atelnyo_lang', 'fr-FR');

    await storeService.createOrder([{ product_id: 1, quantity: 1 }], null, null, null);

    expect(api.post).toHaveBeenCalledWith(
      'marketplace/orders/',
      expect.objectContaining({ language: 'fr' }),
    );
  });

  it('falls back to English for an unsupported stored language', async () => {
    localStorage.setItem('atelnyo_lang', 'de');

    await storeService.createOrder([{ product_id: 1, quantity: 1 }], null, null, null);

    expect(api.post).toHaveBeenCalledWith(
      'marketplace/orders/',
      expect.objectContaining({ language: 'en' }),
    );
  });
});
