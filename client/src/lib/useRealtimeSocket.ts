import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import type {
  AuthSessionRevokedPayload,
  EventUpdatedPayload,
  NotificationNewPayload,
  NotificationType,
  ServerToClientEvents,
  SubmissionUpdatedPayload,
} from '@qms/shared';
import { useAuth } from '@/features/auth/useAuth';
import {
  getAccessToken,
  subscribeAccessTokenChange,
} from '@/lib/api-client';

export interface RealtimeToastItem {
  id: string;
  type: NotificationType;
  titleAr: string;
  bodyAr: string;
  actionPath: string;
}

const TOAST_AUTO_DISMISS_MS = 6000;
const MAX_VISIBLE_TOASTS = 3;

function resolveSocketUrl(): string {
  const configured = import.meta.env.VITE_SOCKET_URL?.replace(/\/+$/, '');
  if (configured) {
    return configured;
  }
  // The API and the socket server are the same backend process. When the
  // API is configured as an absolute URL (e.g. a Railway domain while the
  // frontend sits on Vercel), the socket must target that origin too —
  // falling back to the page origin silently connects to the static
  // frontend host, where no socket server exists.
  const apiUrl = import.meta.env.VITE_API_URL?.replace(/\/+$/, '');
  if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
    try {
      return new URL(apiUrl).origin;
    } catch {
      // fall through to the page origin
    }
  }
  return typeof window !== 'undefined'
    ? window.location.origin
    : 'http://localhost:5000';
}

export function useRealtimeSocket(): {
  toasts: RealtimeToastItem[];
  dismissToast: (id: string) => void;
} {
  const { user, revokeSessionLocally } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [toasts, setToasts] = useState<RealtimeToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }

    const initialToken = getAccessToken();
    if (!initialToken) {
      return;
    }

    const socket: Socket<ServerToClientEvents> = io(resolveSocketUrl(), {
      auth: { token: initialToken },
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });

    const timeoutIds = new Set<ReturnType<typeof setTimeout>>();

    const enqueueToast = (payload: NotificationNewPayload) => {
      const toastItem: RealtimeToastItem = {
        id: payload.notificationId,
        type: payload.type,
        titleAr: payload.titleAr,
        bodyAr: payload.bodyAr,
        actionPath: payload.actionPath,
      };
      setToasts((prev) =>
        [toastItem, ...prev.filter((item) => item.id !== toastItem.id)].slice(
          0,
          MAX_VISIBLE_TOASTS,
        ),
      );
      const timer = setTimeout(() => {
        timeoutIds.delete(timer);
        setToasts((prev) => prev.filter((item) => item.id !== toastItem.id));
      }, TOAST_AUTO_DISMISS_MS);
      timeoutIds.add(timer);
    };

    socket.on('notification:new', (payload: NotificationNewPayload) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      enqueueToast(payload);
    });

    socket.on('submission:updated', (payload: SubmissionUpdatedPayload) => {
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
      void queryClient.invalidateQueries({
        queryKey: ['submissions', 'detail', payload.submissionId],
      });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
    });

    socket.on('event:updated', (payload: EventUpdatedPayload) => {
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({
        queryKey: ['events', 'detail', payload.eventId],
      });
      void queryClient.invalidateQueries({ queryKey: ['submissions'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    });

    socket.on('dashboard:invalidate', () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboards'] });
    });

    socket.on('auth:session_revoked', (payload: AuthSessionRevokedPayload) => {
      socket.disconnect();
      revokeSessionLocally(
        payload.reasonAr || 'تم إنهاء الجلسة من قبل مسؤول النظام',
      );
      navigate('/login', { replace: true });
    });

    const unsubscribeToken = subscribeAccessTokenChange((newToken) => {
      if (!newToken) {
        socket.disconnect();
        return;
      }
      socket.auth = { token: newToken };
      if (!socket.connected) {
        socket.connect();
      }
    });

    return () => {
      unsubscribeToken();
      for (const timer of timeoutIds) {
        clearTimeout(timer);
      }
      timeoutIds.clear();
      socket.disconnect();
    };
  }, [user, queryClient, revokeSessionLocally, navigate]);

  return { toasts: user ? toasts : [], dismissToast };
}
