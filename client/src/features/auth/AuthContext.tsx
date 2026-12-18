import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUserDto, LoginInput, LoginResponseDto } from '@qms/shared';
import {
  apiRequest,
  registerSessionExpiredHandler,
  setAccessToken,
} from '@/lib/api-client';
import { AuthContext, type AuthContextValue } from './useAuth';
import {
  clearSessionMarker,
  hasSessionMarker,
  setSessionMarker,
} from './session-marker';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserDto | null>(null);
  // Logged-out visitors have no session marker, so they skip the blocking
  // `/auth/refresh` round trip and render the public/login UI immediately.
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(() =>
    hasSessionMarker(),
  );
  const [sessionNoticeAr, setSessionNoticeAr] = useState<string | null>(null);

  // Query keys are not user-scoped, so cached lists belong to whoever was
  // logged in when they were fetched. Any session change (logout, expiry,
  // or signing in as a different account in the same browser) must drop the
  // whole cache, or the next account keeps seeing the previous account's
  // stale lists until they expire.
  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    clearSessionMarker();
    queryClient.clear();
  }, [queryClient]);

  const revokeSessionLocally = useCallback(
    (reasonAr: string) => {
      setSessionNoticeAr(reasonAr);
      clearSession();
    },
    [clearSession],
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNoticeAr(null);
  }, []);

  const applySession = useCallback(
    (session: LoginResponseDto) => {
      setSessionNoticeAr(null);
      // A fresh sign-in (including demo-login account switching) must not
      // inherit the previous account's cached queries.
      queryClient.clear();
      setAccessToken(session.accessToken);
      setSessionMarker();
      setUser(session.user);
    },
    [queryClient],
  );

  useEffect(() => {
    registerSessionExpiredHandler(clearSession);
  }, [clearSession]);

  useEffect(() => {
    if (!isBootstrapping) return;

    let cancelled = false;

    async function bootstrapSession() {
      try {
        const res = await apiRequest<LoginResponseDto>('/auth/refresh', {
          method: 'POST',
          skipAuthRefresh: true,
        });
        if (!cancelled) {
          applySession(res.data);
        }
      } catch {
        if (!cancelled) {
          clearSession();
        }
      } finally {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      cancelled = true;
    };
  }, [applySession, clearSession, isBootstrapping]);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthUserDto> => {
      const res = await apiRequest<LoginResponseDto>('/auth/login', {
        method: 'POST',
        body: input,
        skipAuthRefresh: true,
      });
      applySession(res.data);
      return res.data.user;
    },
    [applySession],
  );

  const demoLogin = useCallback(
    async (email: string): Promise<AuthUserDto> => {
      const res = await apiRequest<LoginResponseDto>('/auth/demo-login', {
        method: 'POST',
        body: { email },
        skipAuthRefresh: true,
      });
      applySession(res.data);
      return res.data.user;
    },
    [applySession],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const refreshProfile = useCallback(async (): Promise<void> => {
    const res = await apiRequest<{ user: AuthUserDto }>('/auth/me');
    setUser(res.data.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isBootstrapping,
      sessionNoticeAr,
      login,
      demoLogin,
      logout,
      revokeSessionLocally,
      clearSessionNotice,
      applySession,
      refreshProfile,
    }),
    [
      user,
      isBootstrapping,
      sessionNoticeAr,
      login,
      demoLogin,
      logout,
      revokeSessionLocally,
      clearSessionNotice,
      applySession,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
