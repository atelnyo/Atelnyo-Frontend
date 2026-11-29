import { describe, it, expect, beforeEach, vi } from 'vitest';

const get = vi.fn();
vi.mock('./api', () => ({ default: { get: (...args) => get(...args) } }));

const { getPublicConfig, clearPublicConfig } = await import('./publicConfig');

describe('getPublicConfig', () => {
  beforeEach(() => {
    get.mockReset();
    clearPublicConfig();
  });

  it('shares one request between concurrent callers', async () => {
    get.mockResolvedValue({ data: { recaptcha_site_key: 'abc' } });
    const [a, b, c] = await Promise.all([
      getPublicConfig(), getPublicConfig(), getPublicConfig(),
    ]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(a.recaptcha_site_key).toBe('abc');
  });

  it('reuses the cached copy inside the TTL', async () => {
    get.mockResolvedValue({ data: { google_client_id: 'g' } });
    await getPublicConfig();
    await getPublicConfig();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('refetches when forced', async () => {
    get.mockResolvedValue({ data: { a: 1 } });
    await getPublicConfig();
    get.mockResolvedValue({ data: { a: 2 } });
    const forced = await getPublicConfig({ force: true });
    expect(get).toHaveBeenCalledTimes(2);
    expect(forced.a).toBe(2);
  });

  it('serves the last good copy when a refetch fails', async () => {
    get.mockResolvedValueOnce({ data: { a: 1 } });
    await getPublicConfig();
    get.mockRejectedValueOnce(new Error('offline'));
    await expect(getPublicConfig({ force: true })).resolves.toEqual({ a: 1 });
  });

  it('rejects when there is nothing cached to fall back on', async () => {
    get.mockRejectedValue(new Error('offline'));
    await expect(getPublicConfig()).rejects.toThrow('offline');
  });

  it('returns an empty object for a response without data', async () => {
    get.mockResolvedValue({});
    await expect(getPublicConfig()).resolves.toEqual({});
  });
});
