import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  apiFetch,
  clearAuthTokens,
  getAccessToken,
  readCsrfToken,
  setAuthTokens,
  setSessionExpiredHandler,
  subscribeAuthBroadcast,
  tryRefreshAccessToken,
} from '../lib/api';
import type { AuthResponse, Role, User } from '../types/api';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  hasRole: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const handleSessionExpired = useCallback(() => {
    setUser(null);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(handleSessionExpired);
  }, [handleSessionExpired]);

  // Coordinate refreshed tokens and sign-out across browser tabs via BroadcastChannel.
  useEffect(() => {
    return subscribeAuthBroadcast((message) => {
      if (message.type === 'signed_out') {
        clearAuthTokens(false);
        setUser(null);
      } else if (message.type === 'token_refreshed') {
        const expectedToken = message.accessToken;
        setAuthTokens(expectedToken, message.csrfToken, false);
        void apiFetch<{ user: User }>('/api/auth/me', { skipAuthRefresh: true })
          .then((res) => {
            if (getAccessToken() === expectedToken) {
              setUser(res.user);
            }
          })
          .catch((err: unknown) => {
            if (
              getAccessToken() === expectedToken &&
              err instanceof ApiError &&
              (err.status === 401 || err.status === 403)
            ) {
              clearAuthTokens(false);
              setUser(null);
            }
          });
      }
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      // Avoid noisy 401/403 refresh calls on first visit when no CSRF cookie exists.
      if (!readCsrfToken()) {
        if (active) setLoading(false);
        return;
      }

      try {
        const refreshed = await tryRefreshAccessToken();
        if (!refreshed) {
          if (active) setUser(null);
          return;
        }
        const res = await apiFetch<{ user: User }>('/api/auth/me', { skipAuthRefresh: true });
        if (active && getAccessToken() === refreshed) setUser(res.user);
      } catch (err: unknown) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearAuthTokens(false);
          if (active) setUser(null);
        } else if (active) {
          setAuthNotice('Unable to verify session due to a temporary server or network error.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuthRefresh: true,
    });
    setAuthNotice(null);
    setAuthTokens(res.accessToken, res.csrfToken);
    setUser(res.user);
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const res = await apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
      skipAuthRefresh: true,
    });
    setAuthNotice(null);
    setAuthTokens(res.accessToken, res.csrfToken);
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch<void>('/api/auth/logout', {
        method: 'POST',
        includeCsrf: true,
      });
      setAuthNotice(null);
    } catch (err: unknown) {
      if (!(err instanceof ApiError && err.status === 401)) {
        setAuthNotice(
          'Signed out locally, but the server session cookie could not be revoked. Retry signing out when online.',
        );
      }
    } finally {
      clearAuthTokens();
      setUser(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await apiFetch<void>('/api/auth/logout-all', {
        method: 'POST',
        includeCsrf: true,
      });
      setAuthNotice(null);
    } catch (err: unknown) {
      if (!(err instanceof ApiError && err.status === 401)) {
        setAuthNotice(
          'Signed out locally, but not all server sessions could be revoked. Retry when online.',
        );
      }
    } finally {
      clearAuthTokens();
      setUser(null);
    }
  }, []);

  const hasRole = useCallback(
    (...roles: Role[]) => (user ? roles.includes(user.role) : false),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, authNotice, clearAuthNotice, login, register, logout, logoutAll, hasRole }),
    [user, loading, authNotice, clearAuthNotice, login, register, logout, logoutAll, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
