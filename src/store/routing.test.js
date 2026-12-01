import { describe, it, expect } from 'vitest';
import { storeOrderPath, storeProductPath } from './routing';

describe('storeProductPath', () => {
  it('prefers the slug and encodes it', () => {
    expect(storeProductPath({ id: 7, slug: 'poster kit' }))
      .toBe('/store/products/poster%20kit');
  });

  it('falls back to the numeric id when no slug exists', () => {
    expect(storeProductPath({ id: 42 })).toBe('/store/products/42');
  });

  it('returns null for a product with no usable reference', () => {
    expect(storeProductPath(null)).toBeNull();
    expect(storeProductPath({})).toBeNull();
    expect(storeProductPath({ slug: '' })).toBeNull();
  });
});

describe('storeOrderPath', () => {
  it('builds the short order link', () => {
    expect(storeOrderPath(42)).toBe('/order/42');
    expect(storeOrderPath('7')).toBe('/order/7');
  });

  it('falls back to the account page without an id', () => {
    expect(storeOrderPath(null)).toBe('/account');
    expect(storeOrderPath('')).toBe('/account');
  });
});
