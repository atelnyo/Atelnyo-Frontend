import { describe, it, expect } from 'vitest';
import { hostnameOf, isHttpUrl } from './safeUrl';

describe('hostnameOf', () => {
  it('returns the hostname without www', () => {
    expect(hostnameOf('https://www.example.com/track/1')).toBe('example.com');
    expect(hostnameOf('http://example.com')).toBe('example.com');
  });

  it('never throws on values that would break new URL()', () => {
    expect(hostnameOf('example.com')).toBe('');
    expect(hostnameOf('')).toBe('');
    expect(hostnameOf(null)).toBe('');
    expect(hostnameOf(undefined)).toBe('');
    expect(hostnameOf('not a url')).toBe('');
    expect(hostnameOf('mailto:hi@example.com')).toBe('');
  });
});

describe('isHttpUrl', () => {
  it('accepts absolute http(s) URLs only', () => {
    expect(isHttpUrl('https://atelnyo.site/x')).toBe(true);
    expect(isHttpUrl('example.com')).toBe(false);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
  });
});
