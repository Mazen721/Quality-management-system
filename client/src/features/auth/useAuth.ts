import { createContext, useContext } from 'react';
import type { AuthUserDto, LoginInput, LoginResponseDto } from '@qms/shared';

export interface AuthContextValue {
  user: AuthUserDto | null;
  isBootstrapping: boolean;
  sessionNoticeAr: string | null;
  login: (input: LoginInput) => Promise<AuthUserDto>;
  demoLogin: (email: string) => Promise<AuthUserDto>;
  logout: () => Promise<void>;
  revokeSessionLocally: (reasonAr: string) => void;
  clearSessionNotice: () => void;
  applySession: (session: LoginResponseDto) => void;
  refreshProfile: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
