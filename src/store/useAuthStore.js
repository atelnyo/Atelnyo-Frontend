/**
 * useAuthStore — Authentication State (Zustand)
 *
 * Central store for user session, tokens, and auth status.
 * Backend is the single source of truth — this store mirrors
 * what the API returns, nothing more.
 *
 * API Actions:
 *   login(credentials)      → POST /login/  → {access, refresh, user}
 *   signup(userData)        → POST /signup/ → {access, refresh, user}
 *   logout()                → POST /logout/ → blacklists refresh
 *   fetchMe()               → GET  /me/     → current user
 *   refreshToken()          → POST /refresh/ → {access, refresh}
 */
import { create } from 'zustand';
import { authService } from '../services/api';

/**
 * Tell the rest of the app a session changed.
 *
 * ``App.jsx`` keeps its own ``user`` state for the header and the gated
 * routes, while the Store pages read this zustand store. Without a
 * broadcast, signing in on one side leaves the other showing "Sign in"
 * until a full page reload re-hydrates both from localStorage. The event
 * is one-way (store → listeners) so it cannot loop back into setUser.
 * A ``null`` user means signed out.
 */
const broadcastUser = (user) => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('atelnyo:auth:user-updated', {
      detail: { user: user || null },
    }));
  } catch {
    // A listener must never break the auth flow itself.
  }
};

const initialState = {
  /** Current user object (null = anonymous) */
  user: null,
  /** Loading state for initial session check */
  loading: true,
  /** Error message from last auth attempt */
  error: null,
  /** JWT access token */
  accessToken: null,
  /** JWT refresh token (state value — kept separate from the action) */
  _refreshToken: null,
};

export const useAuthStore = create((set, get) => ({
  ...initialState,

  /* ══════════════════════════════════════════════════════════════
     State Setters
     ══════════════════════════════════════════════════════════════ */

  /** Set the authenticated user (called after login / token refresh) */
  setUser: (user) => {
    broadcastUser(user);
    set({
      user,
      loading: false,
      error: null,
    });
  },

  /** Set tokens from login/refresh response */
  setTokens: (access, refresh) => {
    // Storage can throw (private mode, exhausted quota). The session must
    // still work in memory: a throw here used to surface as a failed login
    // even though the API had accepted the credentials.
    try {
      if (access) localStorage.setItem('access_token', access);
      if (refresh) localStorage.setItem('refresh_token', refresh);
    } catch {
      // Keep the tokens in the store alone; the refresh interceptor still
      // uses them until the tab closes.
    }
    set({ accessToken: access, _refreshToken: refresh });
  },

  /** Clear all auth state (internal — called by async logout action) */
  clearAuth: () => {
    try {
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      // The cached profile must not outlive the session: the Store cart reads
      // it to pick its owner, and a shared browser must not keep showing the
      // last account after sign-out.
      localStorage.removeItem('user');
    } catch {
      // Storage unavailable — the in-memory session below still clears.
    }
    set({ ...initialState, loading: false, _refreshToken: null });
    broadcastUser(null);
  },

  /** Set loading state */
  setLoading: (loading) => set({ loading }),

  /** Set error message */
  setError: (error) => set({ error, loading: false }),

  /** Restore session from localStorage (called on app init) */
  restoreSession: () => {
    const access = localStorage.getItem('access_token');
    const refresh = localStorage.getItem('refresh_token');
    if (access || refresh) {
      set({ accessToken: access, _refreshToken: refresh, loading: true });
      return true;
    }
    set({ loading: false });
    return false;
  },

  /* ══════════════════════════════════════════════════════════════
     API Actions
     ══════════════════════════════════════════════════════════════ */

  /**
   * Login with username/email + password.
   * On success, stores tokens + user in the store and localStorage.
   *
   * @param {{ username?: string, email?: string, password: string }} credentials
   * @returns {Promise<object|null>} user object or null on failure
   */
  login: async (credentials) => {
    set({ loading: true, error: null });
    try {
      const { data: raw } = await authService.login(credentials);
      // Unwrap standardized API envelope ({success, data, ...})
      const payload = raw?.data ?? raw;
      if (payload?.access) {
        get().setTokens(payload.access, payload.refresh);
      }
      if (payload?.user) {
        try { localStorage.setItem('user', JSON.stringify(payload.user)); } catch (_) {}
      }
      set({
        user: payload?.user || null,
        loading: false,
        error: null,
      });
      // Tell App.jsx: it keeps its own ``user`` state for the header and the
      // gated routes. Without this the Store login page signed the visitor in
      // for the Store only, and every gated destination (the admin switch, the
      // Studio products page) bounced back to /store as if they were a guest.
      broadcastUser(payload?.user || null);
      return payload?.user || null;
    } catch (err) {
      const message =
        err?.response?.data?.detail
        || err?.response?.data?.message
        || err?.response?.data?.non_field_errors?.[0]
        || err?.message
        || 'Login failed. Please try again.';
      set({ loading: false, error: message });
      return null;
    }
  },

  /**
   * Create a new account.
   * On success, stores tokens + user in the store and localStorage.
   *
   * @param {{ username: string, email: string, password: string }} userData
   * @returns {Promise<object|null>} user object or null on failure
   */
  signup: async (userData) => {
    set({ loading: true, error: null });
    try {
      const { data: raw } = await authService.signup(userData);
      // Unwrap standardized API envelope ({success, data, ...})
      const payload = raw?.data ?? raw;
      if (payload?.access) {
        get().setTokens(payload.access, payload.refresh);
      }
      if (payload?.user) {
        try { localStorage.setItem('user', JSON.stringify(payload.user)); } catch (_) {}
      }
      set({
        user: payload?.user || null,
        loading: false,
        error: null,
      });
      broadcastUser(payload?.user || null);
      return payload?.user || null;
    } catch (err) {
      // DRF validation errors come as field-keyed objects
      const respData = err?.response?.data;
      let message = 'Signup failed. Please try again.';
      if (typeof respData === 'object' && respData !== null) {
        const firstKey = Object.keys(respData)[0];
        const firstVal = respData[firstKey];
        if (Array.isArray(firstVal)) {
          message = firstVal[0];
        } else if (typeof firstVal === 'string') {
          message = firstVal;
        }
      } else if (typeof respData === 'string') {
        message = respData;
      }
      set({ loading: false, error: message });
      return null;
    }
  },

  /**
   * Logout: blacklists the refresh token server-side, then clears
   * local auth state.
   *
   * @returns {Promise<boolean>} true on success
   */
  logout: async () => {
    const refresh = get()._refreshToken || localStorage.getItem('refresh_token');
    try {
      if (refresh) {
        await authService.logout(refresh);
      }
    } catch { /* silent — tokens may already be invalid */ }
    get().clearAuth();
    return true;
  },

  /**
   * Fetch the current user profile from /api/me/.
   * Called on app init after restoreSession() finds a token.
   *
   * @returns {Promise<object|null>} user object or null on failure
   */
  fetchMe: async () => {
    const token = get().accessToken || localStorage.getItem('access_token');
    if (!token) {
      set({ loading: false });
      return null;
    }
    set({ loading: true });
    try {
      const { data: raw } = await authService.getMe();
      // Unwrap standardized API envelope ({success, data, ...})
      const data = raw?.data ?? raw;
      if (data && data.id) {
        try { localStorage.setItem('user', JSON.stringify(data)); } catch (_) {}
        set({ user: data, loading: false, error: null });
      } else {
        // Response was wrapped but contained no real user
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        set({ ...initialState, loading: false });
      }
      return data || null;
    } catch (err) {
      if (err?.response?.status === 401) {
        // Token invalid — clear everything
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user');
        set({ ...initialState, loading: false });
      } else {
        set({ loading: false, error: err?.message || 'Failed to fetch profile' });
      }
      return null;
    }
  },

  /**
   * Refresh the JWT tokens by calling /api/refresh/.
   *
   * @returns {Promise<boolean>} true if refresh succeeded
   */
  refreshToken: async () => {
    const refresh = get()._refreshToken || localStorage.getItem('refresh_token');
    if (!refresh) return false;
    try {
      const { data: raw } = await authService.refresh(refresh);
      // Unwrap standardized API envelope ({success, data, ...})
      const payload = raw?.data ?? raw;
      if (payload?.access) {
        get().setTokens(payload.access, payload.refresh || refresh);
      }
      return true;
    } catch {
      // Refresh failed — session is dead
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('user');
      set({ ...initialState, loading: false });
      return false;
    }
  },

  /** Convenience getters */
  isAuthenticated: () => !!get().user,
  isStaff: () => get().user?.is_staff ?? false,
  isCreator: () => get().user?.is_creator ?? false,
  role: () => {
    const u = get().user;
    if (!u) return 'guest';
    if (u.is_superuser) return 'admin';
    if (u.is_staff) return 'staff';
    if (u.is_creator) return 'creator';
    return 'student';
  },  }));

export default useAuthStore;
