import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Search } from 'lucide-react';
import {
  EVENT_PRIORITY_LABELS_AR,
  EVENT_PRIORITY_VALUES,
  EVENT_SCOPE_LABELS_AR,
  type EventDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { EventClosureBadge, EventPriorityBadge } from './EventBadges';
import { formatArabicDateTime } from './event-formatters';

export function FacultyEventsPage() {
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [closureFilter, setClosureFilter] = useState('all');

  const eventsQuery = useQuery({
    queryKey: ['events', 'faculty', search, priorityFilter, closureFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      if (closureFilter !== 'all') params.set('isClosed', closureFilter);
      const res = await apiRequest<EventDto[]>(`/events?${params.toString()}`);
      return res.data;
    },
  });

  const events = eventsQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          أحداث رفع الوثائق المطلوبة
        </h1>
        <p className="mt-0.5 text-sm text-[#475569]">
          الأحداث المعلنة من مركز الجودة والتي تستهدف كليتك أو برامجها الأكاديمية.
        </p>
      </div>

      <div className="qms-card overflow-hidden">
        <div className="grid gap-3 border-b border-[#e2e8f0] p-4 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
              aria-hidden="true"
            />
            <Input
              aria-label="بحث في الأحداث المطلوبة"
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
            aria-label="تصفية حسب الحالة"
            value={closureFilter}
            onChange={(e) => setClosureFilter(e.target.value)}
          >
            <option value="all">مفتوح ومغلق</option>
            <option value="false">مفتوحة للتسليم</option>
            <option value="true">أحداث مغلقة</option>
          </Select>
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
              titleAr="لا توجد أحداث رفع وثائق متاحة حالياً"
              descriptionAr="ستظهر هنا جميع الأحداث المعلنة فور نشرها من إدارة مركز الجودة."
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                    <th className="px-4 py-3 text-start">الحدث والتصنيف</th>
                    <th className="px-4 py-3 text-start">النطاق والصيغ</th>
                    <th className="px-4 py-3 text-start">تاريخ الاستحقاق</th>
                    <th className="px-4 py-3 text-start">الأولوية والحالة</th>
                    <th className="px-4 py-3 text-start">تقدم الكلية</th>
                    <th className="px-4 py-3 text-end">التفاصيل</th>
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
                        <div className="mt-0.5 text-xs text-[#64748b]">
                          <BidiText>{ev.allowedFormats.join(' / ')}</BidiText> •{' '}
                          <span className="tabular-nums">{ev.maxFileSizeMb}</span> ميجابايت
                        </div>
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
                      <td className="px-4 py-3.5 text-end">
                        <Button asChild variant="secondary" size="sm">
                          <Link to={`/events/${ev.id}`}>عرض التفاصيل</Link>
                        </Button>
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
                      <span className="block text-xs text-[#64748b]">الإنجاز</span>
                      <span className="tabular-nums font-bold text-navy-dark">
                        {ev.progress.finallyApprovedCount} / {ev.progress.totalSlots} ({ev.progress.completionRate}%)
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-[#f1f5f9] pt-2.5">
                    <Button asChild variant="primary" size="sm" className="w-full">
                      <Link to={`/events/${ev.id}`}>عرض التفاصيل والجهات المستهدفة</Link>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
