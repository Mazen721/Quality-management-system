import { createContext, useContext } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { NotificationsListDto } from '@qms/shared';
import type { ApiSuccessResponse } from '@/lib/api-client';
import {
  fetchNotifications,
  fetchUnreadNotificationsCount,
  type UnreadNotificationsCountDto,
} from './notifications.api';

export type NotificationPopoverQuery = UseQueryResult<
  ApiSuccessResponse<NotificationsListDto>
>;

export type NotificationUnreadCountQuery = UseQueryResult<
  ApiSuccessResponse<UnreadNotificationsCountDto>
>;

export const NotificationBellQueryContext =
  createContext<NotificationUnreadCountQuery | null>(null);

/**
 * Lightweight polling query for the bell badge. Mount it once (via
 * NotificationBellProvider) so desktop and mobile triggers don't create
 * duplicate timers. Polling backs off while the tab is hidden.
 */
export function useNotificationUnreadCountQuery(): NotificationUnreadCountQuery {
  return useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: fetchUnreadNotificationsCount,
    staleTime: 30_000,
    // Plain REST polling (no Socket.io): the backend runs as a Vercel
    // serverless function. Poll every 30s, pause while hidden, and refresh
    // promptly when the tab regains focus.
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

export function useSharedNotificationUnreadCountQuery(): NotificationUnreadCountQuery | null {
  return useContext(NotificationBellQueryContext);
}

/**
 * Loads the 8 recent popover items only while the popover is open.
 */
export function useNotificationPopoverQuery(
  enabled: boolean,
): NotificationPopoverQuery {
  return useQuery({
    queryKey: ['notifications', 'popover'],
    queryFn: () => fetchNotifications({ page: 1, limit: 8 }),
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}
