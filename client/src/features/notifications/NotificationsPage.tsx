import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { NOTIFICATION_TYPE_LABELS_AR, type NotificationDto } from '@qms/shared';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.api';
import { resolveNotificationTarget } from './notification-target';

export function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [legacyNoticeAr, setLegacyNoticeAr] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const listQuery = useQuery({
    queryKey: ['notifications', 'page', page, unreadOnly],
    queryFn: () => fetchNotifications({ page, limit: 15, unreadOnly }),
    // REST polling instead of Socket.io (Vercel serverless backend). Poll
    // slower and pause while the tab is hidden.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
  });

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

  const items = listQuery.data?.data.items ?? [];
  const unreadCount = listQuery.data?.data.unreadCount ?? 0;
  const meta = listQuery.data?.meta;

  function handleOpenNotification(item: NotificationDto): void {
    if (!item.isRead) {
      markReadMutation.mutate(item.id);
    }
    const target = resolveNotificationTarget(item.actionPath);
    if (target.kind === 'legacy') {
      setLegacyNoticeAr(target.noticeAr);
      return;
    }
    setLegacyNoticeAr(null);
    navigate(target.path);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            مركز الإشعارات
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            متابعة تنبيهات رفع الملفات ومراجعة المركز والاعتماد.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          disabled={unreadCount === 0 || markAllMutation.isPending}
          onClick={() => markAllMutation.mutate()}
        >
          <CheckCheck className="h-4 w-4" aria-hidden="true" />
          <span>تحديد الكل كمقروء</span>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setUnreadOnly(false);
            setPage(1);
          }}
          className={cn(
            'min-h-[44px] rounded-full px-4 py-2 text-sm font-bold transition-colors',
            !unreadOnly
              ? 'bg-navy text-white'
              : 'border border-[#cbd5e1] bg-white text-navy hover:bg-[#f4f6f9]',
          )}
        >
          جميع الإشعارات
        </button>
        <button
          type="button"
          onClick={() => {
            setUnreadOnly(true);
            setPage(1);
          }}
          className={cn(
            'inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors',
            unreadOnly
              ? 'bg-navy text-white'
              : 'border border-[#cbd5e1] bg-white text-navy hover:bg-[#f4f6f9]',
          )}
        >
          <span>غير المقروءة فقط</span>
          {unreadCount > 0 ? (
            <span className="tabular-nums rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-navy-dark">
              {unreadCount}
            </span>
          ) : null}
        </button>
      </div>

      {legacyNoticeAr ? (
        <div
          role="alert"
          className="rounded-[10px] border border-[#fcd34d] bg-[#fffbeb] px-4 py-3 text-sm font-bold text-[#92400e]"
        >
          {legacyNoticeAr}
        </div>
      ) : null}

      {listQuery.isLoading ? (
        <LoadingSkeleton variant="rows" count={4} />
      ) : listQuery.isError ? (
        <Card className="border-[#fca5a5] bg-[#fee2e2]">
          <CardContent className="flex flex-col items-start justify-between gap-3 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#7f1d1d]">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>
                {listQuery.error instanceof ApiClientError
                  ? listQuery.error.messageAr
                  : 'تعذر تحميل الإشعارات، يرجى المحاولة مرة أخرى.'}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void listQuery.refetch()}
            >
              إعادة المحاولة
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <EmptyStateCard
          icon={Bell}
          titleAr={
            unreadOnly
              ? 'لا توجد إشعارات غير مقروءة'
              : 'لا توجد إشعارات مسجلة حتى الآن'
          }
          descriptionAr={
            unreadOnly
              ? 'تمت قراءة جميع الإشعارات المتاحة لك.'
              : 'ستظهر هنا تنبيهات الرفع والمراجعة والاعتماد أول ما تصدر.'
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <Card
              key={item.id}
              className={cn(
                'transition-shadow hover:shadow-card-hover',
                !item.isRead && 'border-s-4 border-s-gold bg-[#fcf6e3]/35',
              )}
            >
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => handleOpenNotification(item)}
                  className="min-w-0 flex-1 text-start"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#eaf0f6] px-2.5 py-0.5 text-xs font-bold text-navy">
                      {NOTIFICATION_TYPE_LABELS_AR[item.type]}
                    </span>
                    {!item.isRead ? (
                      <span className="rounded-full bg-gold px-2 py-0.5 text-[0.6875rem] font-bold text-navy-dark">
                        جديد
                      </span>
                    ) : null}
                    <span className="tabular-nums text-xs text-[#64748b]">
                      {formatArabicDateTime(item.createdAt)}
                    </span>
                  </div>
                  <h2 className="mt-2 text-base font-bold text-navy-dark">
                    {item.titleAr}
                  </h2>
                  <p className="mt-1 text-sm text-[#475569]">{item.bodyAr}</p>
                </button>

                <div className="flex shrink-0 items-center gap-2 border-t border-[#e2e8f0] pt-3 sm:border-t-0 sm:pt-0">
                  {!item.isRead ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={markReadMutation.isPending}
                      onClick={() => markReadMutation.mutate(item.id)}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>تحديد كمقروء</span>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => handleOpenNotification(item)}
                  >
                    عرض التفاصيل
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}

          {meta && meta.totalPages > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#e2e8f0] bg-white px-4 py-3">
              <span className="tabular-nums text-sm text-[#475569]">
                صفحة {meta.page} من {meta.totalPages} — إجمالي {meta.total} إشعار
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  <span>السابق</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                >
                  <span>التالي</span>
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
