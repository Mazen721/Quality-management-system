/**
 * Resolve a notification's actionPath against the simplified app's routes.
 * Notifications created by the old shape point at removed routes
 * (/events, /submissions, /dashboards, /reports); clicking one must show
 * a clear Arabic notice instead of silently landing on the home page.
 */
export type NotificationTarget =
  | { kind: 'navigate'; path: string }
  | { kind: 'legacy'; noticeAr: string };

const KNOWN_PREFIXES = [
  '/faculties',
  '/training',
  '/notifications',
  '/users',
  '/programs',
  '/audit-logs',
  '/login',
];

export const LEGACY_NOTIFICATION_NOTICE_AR =
  'الإشعار ده من الشكل القديم للمنصة، والصفحة اللي كان بيودي عليها اتشالت في الشكل المبسط. الشغل الحالي كله من صفحة الكليات وقسم التدريب.';

export function resolveNotificationTarget(
  actionPath: string,
): NotificationTarget {
  const path = (actionPath || '/').split('?')[0] ?? '/';
  if (path === '/') return { kind: 'navigate', path: '/' };
  if (
    KNOWN_PREFIXES.some(
      (prefix) => path === prefix || path.startsWith(`${prefix}/`),
    )
  ) {
    return { kind: 'navigate', path: actionPath };
  }
  return { kind: 'legacy', noticeAr: LEGACY_NOTIFICATION_NOTICE_AR };
}
