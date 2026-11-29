import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarClock,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import {
  EVENT_PRIORITY_LABELS_AR,
  EVENT_PRIORITY_VALUES,
  EVENT_SCOPE_LABELS_AR,
  EVENT_SCOPE_VALUES,
  type CreateEventInput,
  type EventDto,
  type UpdateEventInput,
} from '@qms/shared';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  EventClosureBadge,
  EventPriorityBadge,
  EventVisibilityBadge,
} from './EventBadges';
import { EventClosureModal } from './EventClosureModal';
import { EventFormModal } from './EventFormModal';
import { formatArabicDateTime } from './event-formatters';

export function CenterEventsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<string>('all');
  const [closureFilter, setClosureFilter] = useState<string>('all');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventDto | null>(null);
  const [closureTarget, setClosureTarget] = useState<EventDto | null>(null);
  const [actionErrorAr, setActionErrorAr] = useState<string | null>(null);

  const eventsQuery = useQuery({
    queryKey: [
      'events',
      'center',
      search,
      priorityFilter,
      visibilityFilter,
      closureFilter,
      scopeFilter,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      if (visibilityFilter !== 'all') {
        params.set('isVisibleToUnits', visibilityFilter);
      }
      if (closureFilter !== 'all') params.set('isClosed', closureFilter);
      if (scopeFilter !== 'all') params.set('scope', scopeFilter);

      const res = await apiRequest<EventDto[]>(`/events?${params.toString()}`);
      return res.data;
    },
  });

  const invalidateEvents = () =>
    queryClient.invalidateQueries({ queryKey: ['events'] });

  const saveMutation = useMutation({
    mutationFn: async ({
      payload,
      eventId,
    }: {
      payload: CreateEventInput | UpdateEventInput;
      eventId?: string;
    }) => {
      if (eventId) {
        await apiRequest(`/events/${eventId}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/events', {
          method: 'POST',
          body: payload,
        });
      }
    },
    onSuccess: invalidateEvents,
  });

  const visibilityMutation = useMutation({
    mutationFn: async ({
      eventId,
      isVisibleToUnits,
    }: {
      eventId: string;
      isVisibleToUnits: boolean;
    }) => {
      setActionErrorAr(null);
      await apiRequest(`/events/${eventId}/visibility`, {
        method: 'PATCH',
        body: { isVisibleToUnits },
      });
    },
    onSuccess: invalidateEvents,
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
    onSuccess: invalidateEvents,
  });

  const events = eventsQuery.data ?? [];
  const hasFilters =
    search.trim() !== '' ||
    priorityFilter !== 'all' ||
    visibilityFilter !== 'all' ||
    closureFilter !== 'all' ||
    scopeFilter !== 'all';

  function resetFilters() {
    setSearch('');
    setPriorityFilter('all');
    setVisibilityFilter('all');
    setClosureFilter('all');
    setScopeFilter('all');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            إدارة أحداث رفع الوثائق
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            إنشاء وتوجيه متطلبات الوثائق عبر الكليات والبرامج والتحكم في الظهور والإغلاق.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingEvent(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>إنشاء حدث جديد</span>
        </Button>
      </div>

      {actionErrorAr ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionErrorAr}</span>
        </div>
      ) : null}

      <div className="qms-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e2e8f0] p-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <div className="relative xl:col-span-2">
              <Search
                className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <Input
                aria-label="بحث في أحداث رفع الوثائق"
                placeholder="ابحث بعنوان الحدث أو تصنيف الوثيقة..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ps-9"
              />
            </div>

            <Select
              aria-label="تصفية حسب الأولوية"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="all">كل الأولويات</option>
              {EVENT_PRIORITY_VALUES.map((val) => (
                <option key={val} value={val}>
                  {EVENT_PRIORITY_LABELS_AR[val]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="تصفية حسب الظهور"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value)}
            >
              <option value="all">كل حالات الظهور</option>
              <option value="true">ظاهر لوحدات الجودة</option>
              <option value="false">غير ظاهر (مسودة)</option>
            </Select>

            <Select
              aria-label="تصفية حسب الإغلاق"
              value={closureFilter}
              onChange={(e) => setClosureFilter(e.target.value)}
            >
              <option value="all">مفتوح ومغلق</option>
              <option value="false">أحداث مفتوحة</option>
              <option value="true">أحداث مغلقة</option>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="w-full sm:w-64">
              <Select
                aria-label="تصفية حسب النطاق"
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value)}
              >
                <option value="all">جميع النطاقات</option>
                {EVENT_SCOPE_VALUES.map((val) => (
                  <option key={val} value={val}>
                    {EVENT_SCOPE_LABELS_AR[val]}
                  </option>
                ))}
              </Select>
            </div>

            {hasFilters ? (
              <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                إعادة ضبط التصفية
              </Button>
            ) : null}
          </div>
        </div>

        {eventsQuery.isLoading ? (
          <div className="p-4">
            <LoadingSkeleton variant="rows" count={4} />
          </div>
        ) : eventsQuery.isError ? (
          <div className="p-4">
            <EmptyStateCard
              icon={CalendarClock}
              titleAr="تعذر تحميل قائمة الأحداث"
              descriptionAr={
                eventsQuery.error instanceof ApiClientError
                  ? eventsQuery.error.messageAr
                  : 'حدث خطأ أثناء الاتصال بالخادم.'
              }
              actionLabelAr="إعادة المحاولة"
              onAction={() => void eventsQuery.refetch()}
            />
          </div>
        ) : events.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={CalendarClock}
              titleAr="لا توجد أحداث مطابقة لمعايير البحث"
              descriptionAr="يمكنك إنشاء حدث رفع وثيقة جديد وتحديد الجهات المستهدفة."
              actionLabelAr="إنشاء حدث جديد"
              onAction={() => {
                setEditingEvent(null);
                setFormOpen(true);
              }}
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                    <th className="px-4 py-3 text-start">الحدث والتصنيف</th>
                    <th className="px-4 py-3 text-start">النطاق</th>
                    <th className="px-4 py-3 text-start">الاستحقاق</th>
                    <th className="px-4 py-3 text-start">الحالة والأولوية</th>
                    <th className="px-4 py-3 text-start">الإنجاز</th>
                    <th className="px-4 py-3 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((ev) => (
                    <tr
                      key={ev.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-3.5">
                        <Link
                          to={`/events/${ev.id}`}
                          className="font-semibold text-navy hover:underline"
                        >
                          {ev.titleAr}
                        </Link>
                        <div className="mt-0.5 text-xs text-[#64748b]">
                          {ev.documentCategoryAr}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">
                        <div>{EVENT_SCOPE_LABELS_AR[ev.scope]}</div>
                        {ev.targetFaculty ? (
                          <div className="mt-0.5 text-xs text-[#64748b]">
                            {ev.targetFaculty.nameAr}
                          </div>
                        ) : null}
                        {ev.targetProgram ? (
                          <div className="mt-0.5 text-xs text-[#64748b]">
                            {ev.targetProgram.nameAr}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[#334155]">
                        <div>{formatArabicDateTime(ev.dueDate)}</div>
                        {ev.isOverdue ? (
                          <div className="mt-1">
                            <StatusBadge overdueOnly />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1.5">
                          <EventPriorityBadge priority={ev.priority} />
                          <EventVisibilityBadge isVisible={ev.isVisibleToUnits} />
                          <EventClosureBadge isClosed={ev.isClosed} />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-bold text-navy-dark">
                          {ev.progress.finallyApprovedCount} / {ev.progress.totalSlots}
                        </div>
                        <div className="text-xs text-[#64748b]">
                          {ev.progress.completionRate}% مكتمل
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingEvent(ev);
                              setFormOpen(true);
                            }}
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
                              visibilityMutation.mutate({
                                eventId: ev.id,
                                isVisibleToUnits: !ev.isVisibleToUnits,
                              })
                            }
                          >
                            {ev.isVisibleToUnits ? (
                              <>
                                <EyeOff className="h-4 w-4" aria-hidden="true" />
                                <span>إخفاء</span>
                              </>
                            ) : (
                              <>
                                <Eye className="h-4 w-4" aria-hidden="true" />
                                <span>إظهار</span>
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant={ev.isClosed ? 'secondary' : 'ghost'}
                            size="sm"
                            onClick={() => setClosureTarget(ev)}
                          >
                            {ev.isClosed ? (
                              <>
                                <LockOpen className="h-4 w-4" aria-hidden="true" />
                                <span>فتح</span>
                              </>
                            ) : (
                              <>
                                <Lock className="h-4 w-4" aria-hidden="true" />
                                <span>إغلاق</span>
                              </>
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 p-3 md:hidden">
              {events.map((ev) => (
                <article
                  key={ev.id}
                  className="space-y-3 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <EventPriorityBadge priority={ev.priority} />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <EventVisibilityBadge isVisible={ev.isVisibleToUnits} />
                      <EventClosureBadge isClosed={ev.isClosed} />
                      {ev.isOverdue ? <StatusBadge overdueOnly /> : null}
                    </div>
                  </div>

                  <div>
                    <Link
                      to={`/events/${ev.id}`}
                      className="line-clamp-2 text-[0.9375rem] font-bold text-navy-dark hover:underline"
                    >
                      {ev.titleAr}
                    </Link>
                    <p className="mt-1 text-xs text-[#64748b]">
                      {ev.documentCategoryAr} — {EVENT_SCOPE_LABELS_AR[ev.scope]}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[0.8125rem] text-[#475569]">
                    <div>
                      <span className="block text-xs text-[#64748b]">الاستحقاق</span>
                      <span className="tabular-nums font-medium text-navy-dark">
                        {formatArabicDateTime(ev.dueDate)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-[#64748b]">نسبة الإنجاز</span>
                      <span className="tabular-nums font-bold text-navy-dark">
                        {ev.progress.finallyApprovedCount} / {ev.progress.totalSlots} ({ev.progress.completionRate}%)
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[#f1f5f9] pt-2.5">
                    <Button asChild variant="primary" size="sm" className="flex-1">
                      <Link to={`/events/${ev.id}`}>التفاصيل</Link>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingEvent(ev);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>تعديل</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        visibilityMutation.mutate({
                          eventId: ev.id,
                          isVisibleToUnits: !ev.isVisibleToUnits,
                        })
                      }
                    >
                      {ev.isVisibleToUnits ? 'إخفاء' : 'إظهار'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setClosureTarget(ev)}
                    >
                      {ev.isClosed ? 'فتح' : 'إغلاق'}
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      <EventFormModal
        open={formOpen}
        editingEvent={editingEvent}
        onClose={() => setFormOpen(false)}
        onSubmit={async (payload, eventId) => {
          await saveMutation.mutateAsync({ payload, eventId });
        }}
      />

      <EventClosureModal
        event={closureTarget}
        onClose={() => setClosureTarget(null)}
        onConfirm={async (eventId, isClosed, reasonAr) => {
          await closureMutation.mutateAsync({ eventId, isClosed, reasonAr });
        }}
      />
    </div>
  );
}
