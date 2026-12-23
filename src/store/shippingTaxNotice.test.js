import { describe, expect, it } from 'vitest';
import { getShippingTaxNotice } from './shippingTaxNotice';

describe('getShippingTaxNotice', () => {
  it('uses a domestic notice for the United States', () => {
    expect(getShippingTaxNotice('US').title).toBe('United States');
    expect(getShippingTaxNotice('US').text).toContain('No customs charge');
  });

  it('uses country-specific guidance for supported international destinations', () => {
    expect(getShippingTaxNotice('CA').text).toContain('GST/HST');
    expect(getShippingTaxNotice('AU').text).toContain('Australian customs');
    expect(getShippingTaxNotice('MX').text).toContain('Mexican customs');
  });

  it('falls back to a clear international notice for other countries', () => {
    expect(getShippingTaxNotice('JP', 'Japan')).toEqual({
      title: 'Japan - international delivery',
      text: 'Japan customs may assess import duties, local VAT/GST or sales tax, and carrier or broker fees. These charges are not included in the shipping quote.',
    });
  });
});
