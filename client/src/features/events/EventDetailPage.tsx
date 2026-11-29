import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import {
  EVENT_SCOPES,
  EVENT_SCOPE_LABELS_AR,
  SUBMISSION_TARGET_TYPES,
  USER_ROLES,
  type CreateEventInput,
  type EventDetailDto,
  type SyncTargetsResultDto,
  type UpdateEventInput,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/useAuth';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  EventClosureBadge,
  EventPriorityBadge,
  EventVisibilityBadge,
} from './EventBadges';
import { EventClosureModal } from './EventClosureModal';
import { EventFormModal } from './EventFormModal';
import { formatArabicDateTime } from './event-formatters';

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [closureOpen, setClosureOpen] = useState(false);
  const [syncMessageAr, setSyncMessageAr] = useState<string | null>(null);
  const [actionErrorAr, setActionErrorAr] = useState<string | null>(null);

  const isCenterAdmin = user?.role === USER_ROLES.CENTER_ADMIN;

  const eventQuery = useQuery({
    queryKey: ['events', 'detail', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiRequest<EventDetailDto>(`/events/${id}`);
      return res.data;
    },
  });

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['events', 'detail', id] }),
      queryClient.invalidateQueries({ queryKey: ['events'] }),
    ]);

  const updateMutation = useMutation({
    mutationFn: async (payload: CreateEventInput | UpdateEventInput) => {
      await apiRequest(`/events/${id}`, {
        method: 'PATCH',
        body: payload,
      });
    },
    onSuccess: invalidate,
  });

  const visibilityMutation = useMutation({
    mutationFn: async (isVisibleToUnits: boolean) => {
      setActionErrorAr(null);
      await apiRequest(`/events/${id}/visibility`, {
        method: 'PATCH',
        body: { isVisibleToUnits },
      });
    },
    onSuccess: invalidate,
    onError: (err) => {
      setActionErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحديث حالة ظهور الحدث.',
      );
    },
  });

  const closureMutation = useMutation({
    mutationFn: async ({
      eventId,
      isClosed,
      reasonAr,
    }: {
      eventId: string;
      isClosed: boolean;
      reasonAr: string | null;
    }) => {
      await apiRequest(`/events/${eventId}/closure`, {
        method: 'PATCH',
        body: { isClosed, reasonAr },
      });
    },
    onSuccess: invalidate,
  });

  const syncTargetsMutation = useMutation({
    mutationFn: async () => {
      setActionErrorAr(null);
      const res = await apiRequest<SyncTargetsResultDto>(
        `/events/${id}/sync-targets`,
        { method: 'POST' },
      );
      return res.data;
    },
    onSuccess: async (data) => {
      await invalidate();
      setSyncMessageAr(
        data.addedCount > 0
          ? `تم تحديث الجهات المستهدفة وإضافة ${data.addedCount} تسليم جديد.`
          : 'جميع الكليات والبرامج النشطة مضمنة بالفعل في هذا الحدث.',
      );
    },
    onError: (err) => {
      setActionErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحديث الجهات المستهدفة.',
      );
    },
  });

  if (eventQuery.isLoading) {
    return <LoadingSkeleton variant="cards" count={3} />;
  }

  if (eventQuery.isError || !eventQuery.data) {
    return (
      <EmptyStateCard
        icon={CalendarClock}
        titleAr="تعذر عرض تفاصيل الحدث"
        descriptionAr={
          eventQuery.error instanceof ApiClientError
            ? eventQuery.error.messageAr
            : 'الحدث المطلوب غير متاح أو ليس لديك صلاحية للوصول إليه.'
        }
        actionLabelAr="العودة إلى قائمة الأحداث"
        onAction={() => navigate('/events')}
      />
    );
  }

  const event = eventQuery.data;
  const canManualSyncTargets =
    isCenterAdmin &&
    event.hasBeenPublished &&
    !event.isClosed &&
    (event.scope === EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES ||
      event.scope === EVENT_SCOPES.ALL_PROGRAMS);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/events"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-navy hover:underline"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span>العودة إلى قائمة الأحداث</span>
        </Link>

        {isCenterAdmin ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditOpen(true)}
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>تعديل</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={visibilityMutation.isPending}
              onClick={() =>
                visibilityMutation.mutate(!event.isVisibleToUnits)
              }
            >
              {event.isVisibleToUnits ? (
                <>
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                  <span>إخفاء عن الوحدات</span>
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>إظهار لوحدات الجودة</span>
                </>
              )}
            </Button>

            {canManualSyncTargets ? (
              <Button
                type="button"
                variant="gold"
                size="sm"
                disabled={syncTargetsMutation.isPending}
                onClick={() => {
                  setSyncMessageAr(null);
                  syncTargetsMutation.mutate();
                }}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>تحديث الجهات المستهدفة</span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant={event.isClosed ? 'primary' : 'danger'}
              size="sm"
              onClick={() => setClosureOpen(true)}
            >
              {event.isClosed ? (
                <>
                  <LockOpen className="h-4 w-4" aria-hidden="true" />
                  <span>إعادة فتح الحدث</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>إغلاق الحدث</span>
                </>
              )}
            </Button>
          </div>
        ) : null}
      </div>

      {actionErrorAr ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-4 py-3 text-sm text-[#7f1d1d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionErrorAr}</span>
        </div>
      ) : null}

      {syncMessageAr ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[12px] border border-[#86efac] bg-[#dcfce7] px-4 py-3 text-sm font-semibold text-[#14532d]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{syncMessageAr}</span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <EventPriorityBadge priority={event.priority} />
            {isCenterAdmin ? (
              <EventVisibilityBadge isVisible={event.isVisibleToUnits} />
            ) : null}
            <EventClosureBadge isClosed={event.isClosed} />
            {event.isOverdue ? <StatusBadge overdueOnly /> : null}
          </div>
          <CardTitle className="text-xl text-navy-dark">{event.titleAr}</CardTitle>
          <p className="text-sm text-[#475569]">{event.descriptionAr}</p>
        </CardHeader>

        <CardContent className="grid gap-4 border-t border-[#f1f5f9] pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block text-xs text-[#64748b]">تصنيف الوثيقة</span>
            <strong className="text-navy-dark">{event.documentCategoryAr}</strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">النطاق المستهدف</span>
            <strong className="text-navy-dark">
              {EVENT_SCOPE_LABELS_AR[event.scope]}
            </strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">تاريخ الاستحقاق</span>
            <strong className="tabular-nums text-navy-dark">
              {formatArabicDateTime(event.dueDate)}
            </strong>
          </div>
          <div>
            <span className="block text-xs text-[#64748b]">
              الصيغ والحد الأقصى للحجم
            </span>
            <strong className="text-navy-dark">
              <BidiText>{event.allowedFormats.join(' / ')}</BidiText> —{' '}
              <span className="tabular-nums">{event.maxFileSizeMb}</span> ميجابايت
            </strong>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="qms-card border-s-4 border-s-navy p-4">
          <div className="text-xs font-semibold text-[#475569]">إجمالي التسليمات</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-dark">
            {event.progress.totalSlots}
          </div>
        </div>
        <div className="qms-card border-s-4 border-s-gold p-4">
          <div className="text-xs font-semibold text-[#475569]">نسبة الإنجاز</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-dark">
            {event.progress.completionRate}%
          </div>
        </div>
        <div className="qms-card border-s-4 border-s-[#16a34a] p-4">
          <div className="text-xs font-semibold text-[#475569]">معتمد نهائياً</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-dark">
            {event.progress.finallyApprovedCount}
          </div>
        </div>
        <div className="qms-card border-s-4 border-s-[#e11d48] p-4">
          <div className="text-xs font-semibold text-[#475569]">تسليمات متأخرة</div>
          <div className="mt-1 text-2xl font-extrabold tabular-nums text-navy-dark">
            {event.progress.overdueCount}
          </div>
        </div>
      </div>

      <div className="qms-card overflow-hidden">
        <div className="border-b border-[#e2e8f0] px-4 py-3.5">
          <h2 className="text-base font-bold text-navy-dark">
            الجهات والتسليمات المستهدفة ({event.submissions.length})
          </h2>
        </div>

        {event.submissions.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={CalendarClock}
              titleAr="لا توجد تسليمات مستهدفة مسجلة لهذا الحدث"
              descriptionAr="يمكنك تفعيل الكليات أو البرامج ثم الضغط على «تحديث الجهات المستهدفة»."
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                    <th className="px-4 py-3 text-start">نوع الجهة</th>
                    <th className="px-4 py-3 text-start">الكلية</th>
                    <th className="px-4 py-3 text-start">البرنامج الأكاديمي</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
                    <th className="px-4 py-3 text-start">الإصدار الحالي</th>
                    <th className="px-4 py-3 text-start">آخر تحديث</th>
                    <th className="px-4 py-3 text-end">التسليم</th>
                  </tr>
                </thead>
                <tbody>
                  {event.submissions.map((slot) => (
                    <tr
                      key={slot.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-3.5">
                        <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                          {slot.targetType === SUBMISSION_TARGET_TYPES.FACULTY
                            ? 'مستوى الكلية'
                            : 'مستوى البرنامج'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-navy-dark">
                        <div>{slot.facultyNameAr}</div>
                        <div className="text-xs text-[#64748b]">
                          <BidiText>{slot.facultyCode}</BidiText>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        {slot.programNameAr ? (
                          <div>
                            <div className="font-medium text-navy-dark">
                              {slot.programNameAr}
                            </div>
                            <div className="text-xs text-[#64748b]">
                              <BidiText>{slot.programCode ?? ''}</BidiText>
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={slot.status} isOverdue={slot.isOverdue} />
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[#334155]">
                        {slot.currentVersionNumber > 0 ? (
                          <BidiText>{`v${slot.currentVersionNumber}`}</BidiText>
                        ) : (
                          'لا يوجد'
                        )}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-xs text-[#64748b]">
                        {formatArabicDateTime(slot.updatedAt)}
                      </td>
                      <td className="px-4 py-3.5 text-end">
                        <Button asChild variant="secondary" size="sm">
                          <Link to={`/submissions/${slot.id}`}>فتح التسليم</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 p-3 md:hidden">
              {event.submissions.map((slot) => (
                <article
                  key={slot.id}
                  className="space-y-2.5 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                      {slot.targetType === SUBMISSION_TARGET_TYPES.FACULTY
                        ? 'مستوى الكلية'
                        : 'مستوى البرنامج'}
                    </span>
                    <StatusBadge status={slot.status} isOverdue={slot.isOverdue} />
                  </div>

                  <div>
                    <div className="text-sm font-bold text-navy-dark">
                      {slot.programNameAr ?? slot.facultyNameAr}
                    </div>
                    <div className="text-xs text-[#64748b]">
                      {slot.programNameAr ? `${slot.facultyNameAr} • ` : ''}
                      <BidiText>{slot.programCode ?? slot.facultyCode}</BidiText>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#f1f5f9] pt-2 text-xs text-[#475569]">
                    <span>
                      الإصدار:{' '}
                      {slot.currentVersionNumber > 0 ? (
                        <BidiText>{`v${slot.currentVersionNumber}`}</BidiText>
                      ) : (
                        'لا يوجد'
                      )}
                    </span>
                    <span className="tabular-nums">
                      {formatArabicDateTime(slot.updatedAt)}
                    </span>
                  </div>

                  <div className="border-t border-[#f1f5f9] pt-2">
                    <Button asChild variant="primary" size="sm" className="w-full">
                      <Link to={`/submissions/${slot.id}`}>فتح التسليم</Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      {isCenterAdmin ? (
        <>
          <EventFormModal
            open={editOpen}
            editingEvent={event}
            onClose={() => setEditOpen(false)}
            onSubmit={async (payload) => {
              await updateMutation.mutateAsync(payload);
            }}
          />
          <EventClosureModal
            event={closureOpen ? event : null}
            onClose={() => setClosureOpen(false)}
            onConfirm={async (eventId, isClosed, reasonAr) => {
              await closureMutation.mutateAsync({ eventId, isClosed, reasonAr });
            }}
          />
        </>
      ) : null}
    </div>
  );
}
