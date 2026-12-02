import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Hourglass,
  TrendingUp,
} from 'lucide-react';
import type {
  DashboardVisibilityMode,
  UniversityDashboardDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { EventPriorityBadge } from '@/features/events/EventBadges';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { VisibilityModeToggle } from './components/DashboardShared';
import { FacultyProgressChart } from './components/FacultyProgressChart';
import { StatusDistributionChart } from './components/RtlCharts';

function formatDueDeltaAr(dueDateIso: string, isClosed: boolean): string {
  if (isClosed) return 'حدث مغلق';
  const due = new Date(dueDateIso).getTime();
  if (Number.isNaN(due)) return '—';
  const diffDays = Math.ceil((due - Date.now()) / 86_400_000);
  if (diffDays < 0) {
    return `متأخر بـ ${Math.abs(diffDays)} يوم`;
  }
  if (diffDays === 0) {
    return 'مستحق اليوم';
  }
  return `متبقي ${diffDays} يوم`;
}

export function UniversityDashboardPage() {
  const [visibilityMode, setVisibilityMode] =
    useState<DashboardVisibilityMode>('published');

  const dashboardQuery = useQuery({
    queryKey: ['dashboards', 'university', visibilityMode],
    queryFn: async () => {
      const res = await apiRequest<UniversityDashboardDto>(
        `/dashboards/university?visibilityMode=${visibilityMode}`,
      );
      return res.data;
    },
  });

  const [showAllUrgent, setShowAllUrgent] = useState(false);
  const data = dashboardQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            لوحة متابعة مستوى الجامعة
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            مؤشرات الالتزام المؤسسي ومقارنة أداء الكليات في استيفاء وثائق
            الجودة والاعتماد الأكاديمي.
          </p>
        </div>

        <VisibilityModeToggle
          mode={visibilityMode}
          onChange={setVisibilityMode}
        />
      </div>

      {dashboardQuery.isLoading ? (
        <LoadingSkeleton variant="cards" count={4} />
      ) : dashboardQuery.isError || !data ? (
        <EmptyStateCard
          icon={Building2}
          titleAr="تعذر تحميل لوحة متابعة الجامعة"
          descriptionAr={
            dashboardQuery.error instanceof ApiClientError
              ? dashboardQuery.error.messageAr
              : 'حدث خطأ أثناء جلب مؤشرات المتابعة.'
          }
          actionLabelAr="إعادة المحاولة"
          onAction={() => void dashboardQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                labelAr: 'نسبة الإنجاز العام',
                to: '/submissions',
                value: `${data.summary.completionRate}٪`,
                captionAr: `من كل ${data.summary.activeSlots} ملف مطلوب من الكليات، ${data.summary.finallyApprovedCount} خلصوا واتعتمدوا نهائياً`,
                icon: TrendingUp,
                chipClass: 'bg-navy-tint text-navy',
                valueClass: 'text-navy',
              },
              {
                labelAr: 'ملفات معتمدة نهائياً',
                to: '/submissions?status=FINALLY_APPROVED',
                value: data.summary.finallyApprovedCount,
                captionAr: 'دي الملفات اللي خلصت رحلتها كلها واتقفلت',
                icon: CheckCircle2,
                chipClass: 'bg-[#dcfce7] text-[#15803d]',
                valueClass: 'text-[#15803d]',
              },
              {
                labelAr: 'ملفات لسه شغالة',
                to: '/submissions?statuses=UPLOADED_READY,UNDER_REVIEW,REVIEWED',
                value:
                  data.summary.uploadedReadyCount +
                  data.summary.underReviewCount +
                  data.summary.reviewedCount,
                captionAr: 'اترفعت ولسه في المراجعة أو مستنية الاعتماد الأخير',
                icon: Hourglass,
                chipClass: 'bg-[#fef3c7] text-[#b45309]',
                valueClass: 'text-[#a16207]',
              },
              {
                labelAr: 'ملفات متأخرة',
                to: '/submissions?isOverdue=true',
                value: data.summary.overdueCount,
                captionAr: 'عدى معاد تسليمها ولسه ما خلصتش — دي أهم حاجة تتابعها',
                icon: AlarmClock,
                chipClass: 'bg-[#ffe4e6] text-[#be123c]',
                valueClass: 'text-[#be123c]',
              },
            ].map((kpi) => (
              <Link
                key={kpi.labelAr}
                to={kpi.to}
                className="qms-card block p-4 transition hover:border-navy/40 hover:shadow-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.8125rem] font-bold text-[#64748b]">
                    {kpi.labelAr}
                  </p>
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-full ${kpi.chipClass}`}
                  >
                    <kpi.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
                <p
                  className={`tabular-nums mt-1 text-4xl font-extrabold ${kpi.valueClass}`}
                >
                  {kpi.value}
                </p>
                <p className="mt-2 border-t border-[#f1f5f9] pt-2 text-xs leading-relaxed text-[#475569]">
                  {kpi.captionAr}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-navy">
                  عرض الملفات
                  <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <StatusDistributionChart summary={data.summary} />
            <FacultyProgressChart items={data.facultyComparison} />
          </div>

          <section className="qms-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
              <div className="flex items-center gap-2">
                <AlertCircle
                  className="h-5 w-5 text-[#b91c1c]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-navy-dark lg:text-lg">
                  الأحداث العاجلة والمتأخرة
                </h2>
              </div>
              <Link
                to="/events"
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-bold text-navy hover:underline lg:min-h-0"
              >
                <span>إدارة كافة الأحداث</span>
                <ArrowLeft
                  className="h-3.5 w-3.5 rtl:scale-x-100"
                  aria-hidden="true"
                />
              </Link>
            </div>

            {data.urgentOverdueEvents.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#475569]">
                لا توجد أحداث عاجلة أو متأخرة في نطاق العرض الحالي.
              </div>
            ) : (
              <div className="divide-y divide-[#e2e8f0]">
                {(showAllUrgent
                    ? data.urgentOverdueEvents
                    : data.urgentOverdueEvents.slice(0, 5)
                  ).map((eventItem) => (
                  <div
                    key={eventItem.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between lg:px-5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/events/${eventItem.id}`}
                          className="text-sm font-bold text-navy hover:underline"
                        >
                          {eventItem.titleAr}
                        </Link>
                        <EventPriorityBadge priority={eventItem.priority} />
                        {eventItem.isOverdue ? (
                          <span className="status-badge border-[#fda4af] bg-[#ffe4e6] text-[#881337]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#e11d48]" />
                            <span>متأخر ({eventItem.overdueCount})</span>
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
                        <span>{eventItem.documentCategoryAr}</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {formatDueDeltaAr(
                              eventItem.dueDate,
                              eventItem.isClosed,
                            )}
                          </span>
                        </span>
                        <span className="tabular-nums">
                          الاستحقاق: {formatArabicDateTime(eventItem.dueDate)}
                        </span>
                      </div>
                    </div>

                    <div className="w-full shrink-0 sm:w-52">
                      <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                        <span className="text-[#475569]">نسبة الإنجاز</span>
                        <span className="tabular-nums text-navy-dark">
                          {eventItem.completionRate}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#e2e8f0]">
                        <div
                          className="h-full rounded-full bg-navy transition-all"
                          style={{ width: `${eventItem.completionRate}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {data.urgentOverdueEvents.length > 5 ? (
              <button
                type="button"
                onClick={() => setShowAllUrgent((v) => !v)}
                className="block w-full border-t border-[#e2e8f0] bg-surface-muted/60 px-4 py-3 text-center text-xs font-bold text-navy transition-colors hover:bg-navy-tint"
              >
                {showAllUrgent
                  ? 'عرض أقل'
                  : `لسه في ${data.urgentOverdueEvents.length - 5} حدث كمان — عرض الكل`}
              </button>
            ) : null}
          </section>

          <section className="qms-card overflow-hidden">
            <div className="border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
              <h2 className="text-base font-bold text-navy-dark lg:text-lg">
                مقارنة أداء الكليات
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                اضغط على أي كلية للانتقال إلى لوحة متابعة الكلية وبرامجها
                الأكاديمية.
              </p>
            </div>

            {data.facultyComparison.length === 0 ? (
              <div className="p-6">
                <EmptyStateCard
                  icon={Building2}
                  titleAr="لا توجد كليات نشطة مسجلة"
                  descriptionAr="أضف الكليات من إدارة النظام لعرض مقارنة الأداء."
                />
              </div>
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full border-collapse text-start">
                    <thead>
                      <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                        <th className="px-4 py-3 text-start">الكلية</th>
                        <th className="px-4 py-3 text-start">الرمز</th>
                        <th className="px-4 py-3 text-start">
                          التسليمات النشطة
                        </th>
                        <th className="px-4 py-3 text-start">قيد المراجعة</th>
                        <th className="px-4 py-3 text-start">تعديل / مرفوض</th>
                        <th className="px-4 py-3 text-start">معتمد نهائياً</th>
                        <th className="px-4 py-3 text-start">متأخر</th>
                        <th className="px-4 py-3 text-start">نسبة الإنجاز</th>
                        <th className="px-4 py-3 text-end">التفاصيل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.facultyComparison.map((row) => (
                        <tr
                          key={row.facultyId}
                          className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                        >
                          <td className="px-4 py-3 font-semibold text-navy-dark">
                            {row.nameAr}
                          </td>
                          <td className="px-4 py-3">
                            <BidiText className="rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                              {row.code}
                            </BidiText>
                          </td>
                          <td className="tabular-nums px-4 py-3">
                            {row.activeSlots}
                          </td>
                          <td className="tabular-nums px-4 py-3">
                            {row.uploadedOrInReview}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-semibold text-[#9a3412]">
                            {row.bottlenecksCount}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-bold text-[#14532d]">
                            {row.finallyApprovedCount}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-bold text-[#991b1b]">
                            {row.overdueCount}
                          </td>
                          <td className="px-4 py-3">
                            <span className="tabular-nums font-extrabold text-navy">
                              {row.completionRate}%
                            </span>
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Link
                              to={`/dashboards/faculties/${row.facultyId}`}
                            >
                              <Button type="button" variant="secondary" size="sm">
                                استعراض الكلية
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 p-3 md:hidden">
                  {data.facultyComparison.map((row) => (
                    <div
                      key={row.facultyId}
                      className="rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-navy-dark">
                          {row.nameAr}
                        </span>
                        <BidiText className="rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                          {row.code}
                        </BidiText>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#475569]">
                        <span>
                          الإنجاز:{' '}
                          <strong className="tabular-nums text-navy-dark">
                            {row.completionRate}%
                          </strong>
                        </span>
                        <span>
                          معتمد:{' '}
                          <strong className="tabular-nums text-[#14532d]">
                            {row.finallyApprovedCount} / {row.activeSlots}
                          </strong>
                        </span>
                        <span>
                          قيد المراجعة:{' '}
                          <strong className="tabular-nums">
                            {row.uploadedOrInReview}
                          </strong>
                        </span>
                        <span>
                          متأخر:{' '}
                          <strong className="tabular-nums text-[#991b1b]">
                            {row.overdueCount}
                          </strong>
                        </span>
                      </div>
                      <div className="mt-3 border-t border-[#f1f5f9] pt-2.5">
                        <Link
                          to={`/dashboards/faculties/${row.facultyId}`}
                          className="block"
                        >
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="w-full"
                          >
                            استعراض لوحة الكلية
                          </Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
