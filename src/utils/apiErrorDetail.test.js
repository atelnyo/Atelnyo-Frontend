import { describe, expect, it } from 'vitest';

import { apiFieldErrors, firstApiError } from './apiErrorDetail';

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

  it('reads non_field_errors as the message', () => {
    const err = { response: { data: { non_field_errors: ['A product needs a price.'] } } };
    expect(firstApiError(err)).toBe('A product needs a price.');
  });

  it('falls back when there is no response body', () => {
    expect(firstApiError(new Error('Network Error'), 'Could not save.')).toBe('Could not save.');
    expect(firstApiError(undefined, 'Could not save.')).toBe('Could not save.');
  });
});

describe('apiFieldErrors', () => {
  it('maps each rejected field to its first message', () => {
    const err = {
      response: {
        data: {
          title: ['This field may not be blank.'],
          price: ['Ensure this value is greater than 0.'],
          category: ['Invalid category.'],
        },
      },
    };
    expect(apiFieldErrors(err)).toEqual({
      title: 'This field may not be blank.',
      price: 'Ensure this value is greater than 0.',
      category: 'Invalid category.',
    });
  });

  it('leaves toast-only keys out', () => {
    const err = {
      response: {
        data: { detail: 'Nope.', non_field_errors: ['Overall problem.'], stock: ['Too high.'] },
      },
    };
    expect(apiFieldErrors(err)).toEqual({ stock: 'Too high.' });
  });

  it('returns nothing when there is no field error', () => {
    expect(apiFieldErrors({ response: { data: { detail: 'Nope.' } } })).toEqual({});
    expect(apiFieldErrors(new Error('Network Error'))).toEqual({});
  });
});
