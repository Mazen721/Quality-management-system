import type {
  MarkAllNotificationsReadDto,
  MarkNotificationReadDto,
  NotificationsListDto,
} from '@qms/shared';
import { apiRequest, type ApiSuccessResponse } from '@/lib/api-client';

export interface FetchNotificationsParams {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
}

export interface UnreadNotificationsCountDto {
  unreadCount: number;
}

export function fetchUnreadNotificationsCount(): Promise<
  ApiSuccessResponse<UnreadNotificationsCountDto>
> {
  return apiRequest<UnreadNotificationsCountDto>('/notifications/unread-count');
}

export function fetchNotifications(
  params: FetchNotificationsParams = {},
): Promise<ApiSuccessResponse<NotificationsListDto>> {
  const searchParams = new URLSearchParams();
  if (params.page !== undefined) {
    searchParams.set('page', String(params.page));
  }
  if (params.limit !== undefined) {
    searchParams.set('limit', String(params.limit));
  }
  if (params.unreadOnly) {
    searchParams.set('unreadOnly', 'true');
  }
  const queryString = searchParams.toString();
  const path = queryString ? `/notifications?${queryString}` : '/notifications';
  return apiRequest<NotificationsListDto>(path);
}

export function markNotificationRead(
  notificationId: string,
): Promise<ApiSuccessResponse<MarkNotificationReadDto>> {
  return apiRequest<MarkNotificationReadDto>(
    `/notifications/${notificationId}/read`,
    { method: 'PATCH' },
  );
}

export function markAllNotificationsRead(): Promise<
  ApiSuccessResponse<MarkAllNotificationsReadDto>
> {
  return apiRequest<MarkAllNotificationsReadDto>('/notifications/read-all', {
    method: 'PATCH',
  });
}
