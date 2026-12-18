import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { NOTIFICATION_TYPE_LABELS_AR, type NotificationDto } from '@qms/shared';
import { Button } from '@/components/ui/button';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { cn } from '@/lib/cn';
import {
  useNotificationPopoverQuery,
  useNotificationUnreadCountQuery,
  useSharedNotificationUnreadCountQuery,
  type NotificationUnreadCountQuery,
} from './notification-bell-context';
import {
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.api';
import { resolveNotificationTarget } from './notification-target';

export function NotificationBellPopover({
  compact = false,
}: {
  compact?: boolean;
}) {
  const sharedUnreadCountQuery = useSharedNotificationUnreadCountQuery();
  if (sharedUnreadCountQuery) {
    return (
      <NotificationBellPopoverContent
        compact={compact}
        unreadCountQuery={sharedUnreadCountQuery}
      />
    );
  }
  return <StandaloneNotificationBellPopover compact={compact} />;
}

function StandaloneNotificationBellPopover({ compact }: { compact: boolean }) {
  const unreadCountQuery = useNotificationUnreadCountQuery();
  return (
    <NotificationBellPopoverContent
      compact={compact}
      unreadCountQuery={unreadCountQuery}
    />
  );
}

function NotificationBellPopoverContent({
  compact,
  unreadCountQuery,
}: {
  compact: boolean;
  unreadCountQuery: NotificationUnreadCountQuery;
}) {
  const [open, setOpen] = useState(false);
  const [legacyNoticeAr, setLegacyNoticeAr] = useState<string | null>(null);
  const notificationsQuery = useNotificationPopoverQuery(open);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const items = notificationsQuery.data?.data.items ?? [];
  const unreadCount = unreadCountQuery.data?.data.unreadCount ?? 0;

  function handleSelectNotification(item: NotificationDto): void {
    if (!item.isRead) {
      markReadMutation.mutate(item.id);
    }
    const target = resolveNotificationTarget(item.actionPath);
    if (target.kind === 'legacy') {
      setLegacyNoticeAr(target.noticeAr);
      return;
    }
    setLegacyNoticeAr(null);
    setOpen(false);
    navigate(target.path);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="الإشعارات"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={cn(
          'relative inline-flex items-center justify-center rounded-[10px] text-white transition-colors hover:bg-navy-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
          compact ? 'h-11 w-11' : 'h-10 w-10',
        )}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="unread-notifications-badge"
            className={cn(
              'tabular-nums absolute inline-flex items-center justify-center rounded-full bg-gold font-bold text-navy-dark',
              compact
                ? 'top-1.5 end-1.5 min-w-4 px-1 text-[0.625rem] leading-4'
                : '-top-0.5 -end-0.5 min-w-5 px-1.5 py-0.5 text-[0.6875rem] leading-none',
            )}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="قائمة الإشعارات الحديثة"
          className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-[14px] border border-[#e2e8f0] bg-white text-navy-dark shadow-modal sm:absolute sm:inset-auto sm:top-full sm:end-0 sm:mt-2 sm:w-[390px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-navy-dark">الإشعارات</h2>
              {unreadCount > 0 ? (
                <span className="tabular-nums rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-navy-dark">
                  {unreadCount} غير مقروء
                </span>
              ) : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={unreadCount === 0 || markAllMutation.isPending}
              onClick={() => markAllMutation.mutate()}
              className="min-h-[44px] px-2.5 text-xs lg:min-h-[36px]"
            >
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              <span>تحديد الكل كمقروء</span>
            </Button>
          </div>

          {legacyNoticeAr ? (
            <div
              role="alert"
              className="border-b border-[#fcd34d] bg-[#fffbeb] px-4 py-3 text-sm font-bold text-[#92400e]"
            >
              {legacyNoticeAr}
            </div>
          ) : null}
          <div className="max-h-[360px] divide-y divide-[#e2e8f0] overflow-y-auto">
            {notificationsQuery.isLoading ||
            (open && notificationsQuery.isPending) ? (
              <div className="p-4 text-center text-sm text-[#64748b]">
                جارٍ تحميل الإشعارات...
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#64748b]">
                لا توجد إشعارات حالياً.
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNotification(item)}
                  className={cn(
                    'flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-[#f4f6f9]',
                    !item.isRead && 'bg-[#fcf6e3]/45',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full',
                      item.isRead ? 'bg-[#cbd5e1]' : 'bg-gold',
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[#eaf0f6] px-2 py-0.5 text-[0.6875rem] font-bold text-navy">
                        {NOTIFICATION_TYPE_LABELS_AR[item.type]}
                      </span>
                      <span className="tabular-nums text-[0.6875rem] text-[#64748b]">
                        {formatArabicDateTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-navy-dark">
                      {item.titleAr}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[#475569]">
                      {item.bodyAr}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="border-t border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="flex min-h-[36px] items-center justify-center gap-1.5 rounded-[8px] text-xs font-bold text-navy transition-colors hover:bg-[#eaf0f6]"
            >
              <span>عرض جميع الإشعارات</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
