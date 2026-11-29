import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isDown,
  noteFailure,
  noteSuccess,
  declareOutage,
  reset,
  isIgnorableFailure,
  snapshot,
  setMaintenance,
  clearMaintenance,
  SERVICE_HEALTH_EVENT,
  FAILURE_THRESHOLD,
  WINDOW_MS,
} from './serviceHealth';

const serverError = () => Object.assign(new Error('boom'), { response: { status: 500 } });
const networkError = () => Object.assign(new Error('offline'), { code: 'ERR_NETWORK' });

describe('serviceHealth', () => {
  beforeEach(() => {
    reset();
    clearMaintenance();
  });

  it('stays up below the failure threshold', () => {
    for (let i = 0; i < FAILURE_THRESHOLD - 1; i++) noteFailure(serverError(), 1000 + i);
    expect(isDown(1000 + FAILURE_THRESHOLD)).toBe(false);
  });

  it('opens after consecutive 5xx failures and emits one event', () => {
    const spy = vi.fn();
    window.addEventListener(SERVICE_HEALTH_EVENT, spy);
    for (let i = 0; i < FAILURE_THRESHOLD; i++) noteFailure(serverError(), 1000 + i);
    expect(isDown(1005)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].detail.down).toBe(true);
    window.removeEventListener(SERVICE_HEALTH_EVENT, spy);
  });

  it('counts network errors and timeouts, not auth/404/429/cancels', () => {
    expect(isIgnorableFailure(serverError())).toBe(false);
    expect(isIgnorableFailure(networkError())).toBe(false);
    expect(isIgnorableFailure({ response: { status: 401 } })).toBe(true);
    expect(isIgnorableFailure({ response: { status: 404 } })).toBe(true);
    expect(isIgnorableFailure({ response: { status: 429 } })).toBe(true);
    expect(isIgnorableFailure({ code: 'ERR_CANCELED' })).toBe(true);
    expect(isIgnorableFailure({ isServiceUnavailable: true })).toBe(true);

    for (let i = 0; i < 10; i++) noteFailure({ response: { status: 401 } }, 2000 + i);
    expect(isDown(2010)).toBe(false);
  });

  it('lets exactly one probe through after the window', () => {
    for (let i = 0; i < FAILURE_THRESHOLD; i++) noteFailure(serverError(), 1000);
    expect(isDown(1000 + WINDOW_MS - 1)).toBe(true);
    expect(isDown(1000 + WINDOW_MS)).toBe(false); // the probe
    expect(isDown(1000 + WINDOW_MS + 1)).toBe(true); // everyone else waits
  });

  it('re-opens immediately when the probe fails', () => {
    for (let i = 0; i < FAILURE_THRESHOLD; i++) noteFailure(serverError(), 1000);
    isDown(1000 + WINDOW_MS); // probe slot
    noteFailure(networkError(), 1000 + WINDOW_MS + 10);
    expect(isDown(1000 + WINDOW_MS + 11)).toBe(true);
  });

  it('closes on success and emits the recovery event', () => {
    const spy = vi.fn();
    for (let i = 0; i < FAILURE_THRESHOLD; i++) noteFailure(serverError(), 1000);
    window.addEventListener(SERVICE_HEALTH_EVENT, spy);
    noteSuccess();
    expect(isDown(1100)).toBe(false);
    expect(spy.mock.calls.at(-1)[0].detail.down).toBe(false);
    window.removeEventListener(SERVICE_HEALTH_EVENT, spy);
  });

  it('opens immediately when the server declares an outage', () => {
    const spy = vi.fn();
    window.addEventListener(SERVICE_HEALTH_EVENT, spy);

    // No prior failures at all — a 503 with a code is a declaration.
    declareOutage({ code: 'db_quota_exhausted', retryAfterSeconds: 600, now: 5000 });

    expect(isDown(5001)).toBe(true);
    expect(snapshot(5001).outage).toEqual({
      code: 'db_quota_exhausted',
      retryAfterSeconds: 600,
      since: 5000,
    });
    expect(spy.mock.calls.at(-1)[0].detail.outage.code).toBe('db_quota_exhausted');
    window.removeEventListener(SERVICE_HEALTH_EVENT, spy);
  });

  it('forgets the declared reason on the first success', () => {
    declareOutage({ code: 'database_error', now: 5000 });
    noteSuccess();
    expect(snapshot().outage).toBe(null);
    expect(isDown()).toBe(false);
  });

  it('tracks maintenance separately from outages', () => {
    setMaintenance('read_only');
    expect(snapshot().maintenance).toEqual({ scope: 'read_only', since: expect.any(Number) });
    clearMaintenance();
    expect(snapshot().maintenance).toBe(null);
  });
});
