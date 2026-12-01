import { describe, it, expect } from 'vitest';
import { buildCategoryOptions, categoryPayloadValue } from './categoryOptions';

const CATEGORIES = [
  { id: 3, name: 'Books', slug: 'books' },
  { id: 7, name: 'Templates', slug: 'templates' },
  { id: 9, name: '', slug: 'music' },
];

describe('buildCategoryOptions', () => {
  it('maps the real categories to id/value options', () => {
    expect(buildCategoryOptions(CATEGORIES, {})).toEqual([
      { value: '3', label: 'Books' },
      { value: '7', label: 'Templates' },
      { value: '9', label: 'music' },
    ]);
  });

  it('keeps a category the product still points at but the list omits', () => {
    const options = buildCategoryOptions(CATEGORIES, { id: 42, name: 'Legacy' });

    expect(options.at(-1)).toEqual({ value: '42', label: 'Legacy (archived)' });
  });

  it('does not duplicate the current category', () => {
    const options = buildCategoryOptions(CATEGORIES, { id: 7, name: 'Templates' });

    expect(options.filter((option) => option.value === '7')).toHaveLength(1);
  });

  it('survives a failed/empty category request', () => {
    expect(buildCategoryOptions(null, {})).toEqual([]);
    expect(buildCategoryOptions([], { id: '', name: '' })).toEqual([]);
  });
});

describe('categoryPayloadValue', () => {
  it('sends a numeric id so the backend never auto-creates a label', () => {
    expect(categoryPayloadValue('7')).toBe(7);
    expect(categoryPayloadValue(7)).toBe(7);
  });

  it('clears the field for an empty or unknown selection', () => {
    expect(categoryPayloadValue('')).toBeUndefined();
    expect(categoryPayloadValue(null)).toBeUndefined();
    expect(categoryPayloadValue('not-an-id')).toBeUndefined();
  });
});

