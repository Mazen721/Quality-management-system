import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { AuthUserDto, LoginInput, LoginResponseDto } from '@qms/shared';
import {
  apiRequest,
  registerSessionExpiredHandler,
  setAccessToken,
} from '@/lib/api-client';
import { AuthContext, type AuthContextValue } from './useAuth';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [sessionNoticeAr, setSessionNoticeAr] = useState<string | null>(null);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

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

  const applySession = useCallback((session: LoginResponseDto) => {
    setSessionNoticeAr(null);
    setAccessToken(session.accessToken);
    setUser(session.user);
  }, []);

  useEffect(() => {
    registerSessionExpiredHandler(clearSession);
  }, [clearSession]);

  useEffect(() => {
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
  }, [applySession, clearSession]);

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
