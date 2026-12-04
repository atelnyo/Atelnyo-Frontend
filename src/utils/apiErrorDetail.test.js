import { describe, expect, it } from 'vitest';

import { firstApiError } from './apiErrorDetail';

describe('firstApiError', () => {
  it('keeps a DRF detail message', () => {
    const err = { response: { data: { detail: 'You need a verified identity to sell products.' } } };
    expect(firstApiError(err)).toBe('You need a verified identity to sell products.');
  });

  it('reads a field validation error instead of the status text', () => {
    const err = {
      message: 'Request failed with status code 400',
      response: { data: { price: ['Ensure this value is greater than 0.'], title: ['Required.'] } },
    };
    expect(firstApiError(err)).toBe('Ensure this value is greater than 0.');
  });

  it('skips empty values and nested objects it cannot read', () => {
    const err = { response: { data: { detail: '', gallery: [], category: ['Invalid category.'] } } };
    expect(firstApiError(err)).toBe('Invalid category.');
  });

  it('accepts a plain string body', () => {
    expect(firstApiError({ response: { data: 'Bad Gateway' } })).toBe('Bad Gateway');
  });

  it('falls back when there is no response body', () => {
    expect(firstApiError(new Error('Network Error'), 'Could not save.')).toBe('Could not save.');
    expect(firstApiError(undefined, 'Could not save.')).toBe('Could not save.');
  });
});
