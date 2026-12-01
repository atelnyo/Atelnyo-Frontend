import { describe, it, expect } from 'vitest';
import { getRobotsDirective, isIndexable } from './seoConfig';

// Store pages that are real, public listings. They emit a canonical through
// SEOHead, so NoindexRoute must NOT flip their robots meta to noindex — with
// no registry entry the conservative "unknown route" fallback did exactly
// that, and Google drops a page that says both "canonical" and "noindex".
const INDEXABLE_STORE_PAGES = [
  '/store',
  '/store/products/mens-fur-and-leather-boots',
  '/store/categories/book',
  '/store/sellers/atelnyo',
];

// Per-user, transient or transactional Store pages: reachable, never indexed.
const NOINDEX_STORE_PAGES = [
  '/store/search',
  '/store/cart',
  '/store/claim',
  '/store/login',
  '/store/manage',
  '/store/favorites',
];

describe('Store robots directives', () => {
  it.each(INDEXABLE_STORE_PAGES)('%s is indexable', (path) => {
    expect(getRobotsDirective(path)).toContain('index');
    expect(getRobotsDirective(path)).not.toContain('noindex');
    expect(isIndexable(path)).toBe(true);
  });

  it.each(NOINDEX_STORE_PAGES)('%s stays out of the index', (path) => {
    expect(getRobotsDirective(path)).toContain('noindex');
    expect(isIndexable(path)).toBe(false);
  });
});
