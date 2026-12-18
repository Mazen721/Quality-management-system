import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthUserDto, LoginInput, LoginResponseDto } from '@qms/shared';
import {
  apiRequest,
  refreshAccessToken,
  registerSessionExpiredHandler,
  setAccessToken,
  type RefreshOutcome,
} from '@/lib/api-client';
import { AuthContext, type AuthContextValue } from './useAuth';
import {
  clearSessionMarker,
  hasSessionMarker,
  setSessionMarker,
} from './session-marker';

// StrictMode mounts effects twice in development. Sharing this promise keeps
// the initial bootstrap to a single refresh request (refreshAccessToken also
// deduplicates concurrent callers and serializes tabs with Web Locks).
let bootstrapSessionPromise: Promise<RefreshOutcome> | null = null;

function loadBootstrapSession(): Promise<RefreshOutcome> {
  if (!bootstrapSessionPromise) {
    bootstrapSessionPromise = refreshAccessToken().finally(() => {
      bootstrapSessionPromise = null;
    });
  }
  return bootstrapSessionPromise;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUserDto | null>(null);
  // Logged-out visitors have no session marker, so they skip the blocking
  // `/auth/refresh` round trip and render the public/login UI immediately.
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(() =>
    hasSessionMarker(),
  );
  const [sessionNoticeAr, setSessionNoticeAr] = useState<string | null>(null);
  // Set once the user explicitly signs in/out in this tab, so the
  // background pre-marker migration refresh below can never overwrite a
  // deliberate sign-in (e.g. switching demo accounts) with the old session.
  const explicitAuthActionRef = useRef(false);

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
    let cancelled = false;

    async function bootstrapSession() {
      // With a marker this blocks first render (known signed-in browser).
      // Without one it still runs, but in the background: browsers signed
      // in before the marker existed have a valid refresh cookie and must
      // be migrated (marker set on success), not forced to log in again,
      // while logged-out visitors render immediately.
      const blocking = hasSessionMarker();
      try {
        const outcome = await loadBootstrapSession();
        if (cancelled) return;
        if (outcome.status === 'ok' && !explicitAuthActionRef.current) {
          applySession(outcome.session);
        } else if (
          outcome.status === 'rejected' &&
          !explicitAuthActionRef.current
        ) {
          clearSession();
        }
        // Transient network/server error: keep the marker so the next
        // load retries instead of kicking a still-signed-in user out.
      } finally {
        if (!cancelled && blocking) {
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      cancelled = true;
    };
    // Runs once on mount; applySession/clearSession are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(
    async (input: LoginInput): Promise<AuthUserDto> => {
      explicitAuthActionRef.current = true;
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
      explicitAuthActionRef.current = true;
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
    explicitAuthActionRef.current = true;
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
    // A successful profile fetch proves a live session: (re)set the marker.
    setSessionMarker();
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
