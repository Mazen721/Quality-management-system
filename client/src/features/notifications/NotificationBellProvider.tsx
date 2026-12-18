import type { ReactNode } from 'react';
import {
  NotificationBellQueryContext,
  useNotificationUnreadCountQuery,
} from './notification-bell-context';

/**
 * Mounts the notification unread-count polling query once for the whole
 * authenticated shell. Both desktop and mobile bell popovers consume the
 * shared result.
 */
export function NotificationBellProvider({ children }: { children: ReactNode }) {
  const query = useNotificationUnreadCountQuery();
  return (
    <NotificationBellQueryContext.Provider value={query}>
      {children}
    </NotificationBellQueryContext.Provider>
  );
}
