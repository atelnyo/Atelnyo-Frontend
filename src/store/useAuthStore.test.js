// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../services/api', () => ({
  authService: {
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    getMe: vi.fn(),
    refresh: vi.fn(),
  },
}));

import { authService } from '../services/api';
import { useAuthStore } from './useAuthStore';

const EVENT = 'atelnyo:auth:user-updated';

describe('useAuthStore session broadcast', () => {
  let handler;

  beforeEach(() => {
    localStorage.clear();
    useAuthStore.setState({ user: null, loading: false, accessToken: null, _refreshToken: null });
    handler = vi.fn();
    window.addEventListener(EVENT, handler);
  });

  afterEach(() => {
    window.removeEventListener(EVENT, handler);
  });

  it('announces a signed-in user so the app updates without a reload', () => {
    const user = { id: 1, username: 'amy', email: 'amy@example.com' };

    useAuthStore.getState().setUser(user);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].detail.user).toEqual(user);
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it('announces the user after a password login so gated routes open', async () => {
    const user = { id: 2, username: 'owner', is_staff: true };
    authService.login.mockResolvedValue({ data: { access: 'a', refresh: 'r', user } });

    const signedIn = await useAuthStore.getState().login({ username: 'owner', password: 'x' });

    expect(signedIn).toEqual(user);
    // The Store login page signs in through this action. App.jsx keeps its
    // own user state for the header and the guarded routes, so a login that
    // stays silent leaves a staff member looking like a guest there — the
    // admin switch and the Studio products page then bounce back to /store.
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].detail.user).toEqual(user);
  });

  it('announces a sign-out when the session is cleared', () => {
    useAuthStore.getState().setUser({ id: 1, username: 'amy' });
    handler.mockClear();

    useAuthStore.getState().clearAuth();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0].detail.user).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });
});
