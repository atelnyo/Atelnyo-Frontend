import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./publicConfig', () => ({ getPublicConfig: vi.fn() }));
vi.mock('./api', () => ({ default: { get: vi.fn() } }));

import api from './api';
import { getPublicConfig } from './publicConfig';
import {
  isStoreOnly,
  loadPlatformMode,
  platformModeState,
  resetPlatformModeForTest,
  subscribeToPlatformMode,
} from './platformMode';

describe('platformMode', () => {
  beforeEach(() => {
    resetPlatformModeForTest();
    getPublicConfig.mockReset();
    api.get.mockReset();
    api.get.mockRejectedValue(new Error('no platform-mode endpoint'));
  });

  it('defaults to full so a slow config fetch never hides the platform', () => {
    expect(platformModeState().mode).toBe('full');
    expect(isStoreOnly()).toBe(false);
  });

  it('reads the mode, reopening label and Studio flag from public config', async () => {
    getPublicConfig.mockResolvedValue({
      platform_mode: 'store_only',
      reopen_target: '  Coming soon  ',
      store_only_allow_studio: false,
    });

    const state = await loadPlatformMode();

    expect(state).toEqual({
      mode: 'store_only',
      reopenTarget: 'Coming soon',
      allowStudio: false,
    });
    expect(isStoreOnly()).toBe(true);
  });

  it('treats any unknown mode value as full', async () => {
    getPublicConfig.mockResolvedValue({ platform_mode: 'store_onlyy' });
    expect((await loadPlatformMode()).mode).toBe('full');
  });

  it('notifies subscribers once per real change', async () => {
    const listener = vi.fn();
    subscribeToPlatformMode(listener);
    getPublicConfig.mockResolvedValue({ platform_mode: 'store_only' });

    await loadPlatformMode();
    await loadPlatformMode();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('prefers /api/platform-mode/, which works without the database', async () => {
    api.get.mockResolvedValue({
      data: { platform_mode: 'store_only', reopen_target: 'Coming soon', source: 'environment' },
    });

    const state = await loadPlatformMode();

    expect(api.get).toHaveBeenCalledWith('platform-mode/', undefined);
    expect(state.mode).toBe('store_only');
    expect(getPublicConfig).not.toHaveBeenCalled();
  });

  it('falls back to /config/public/ when the new endpoint is missing', async () => {
    api.get.mockRejectedValue(new Error('404'));
    getPublicConfig.mockResolvedValue({ platform_mode: 'store_only' });

    expect((await loadPlatformMode()).mode).toBe('store_only');
  });

  it('keeps the last known mode when the config fetch fails', async () => {
    getPublicConfig.mockResolvedValue({ platform_mode: 'store_only' });
    await loadPlatformMode();

    getPublicConfig.mockRejectedValue(new Error('offline'));
    api.get.mockRejectedValue(new Error('offline'));
    const state = await loadPlatformMode({ force: true });

    // Guessing "full" would flash the whole platform open during an outage.
    expect(state.mode).toBe('store_only');
  });
});
