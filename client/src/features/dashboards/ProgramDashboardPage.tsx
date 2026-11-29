import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, FileCheck2 } from 'lucide-react';
import {
  USER_ROLES,
  type DashboardVisibilityMode,
  type ProgramDashboardDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/useAuth';
import { EventPriorityBadge } from '@/features/events/EventBadges';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import {
  DashboardKpiStrip,
  StatusCountsStrip,
  VisibilityModeToggle,
} from './components/DashboardShared';
import { StatusDistributionChart } from './components/RtlCharts';

export function ProgramDashboardPage() {
  const { programId = '' } = useParams<{ programId: string }>();
  const { user } = useAuth();
  const isCenterAdmin = user?.role === USER_ROLES.CENTER_ADMIN;

  const [visibilityMode, setVisibilityMode] =
    useState<DashboardVisibilityMode>('published');

  const dashboardQuery = useQuery({
    queryKey: [
      'dashboards',
      'program',
      programId,
      isCenterAdmin ? visibilityMode : 'published',
    ],
    enabled: Boolean(programId),
    queryFn: async () => {
      const modeQuery = isCenterAdmin
        ? `?visibilityMode=${visibilityMode}`
        : '';
      const res = await apiRequest<ProgramDashboardDto>(
        `/dashboards/programs/${programId}${modeQuery}`,
      );
      return res.data;
    },
  });

  const data = dashboardQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            to={
              isCenterAdmin && data
                ? `/dashboards/faculties/${data.program.facultyId}`
                : '/'
            }
            className="mb-1.5 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-navy hover:underline lg:min-h-0"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {data
                ? `العودة إلى لوحة ${data.program.facultyNameAr}`
                : 'العودة إلى لوحة الكلية'}
            </span>
          </Link>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            {data
              ? `لوحة متابعة برنامج ${data.program.nameAr}`
              : 'لوحة متابعة مستوى البرنامج'}
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            {data
              ? `${data.program.facultyNameAr} — ${data.program.degreeTypeAr}`
              : 'مؤشر جاهزية البرنامج ومصفوفة الوثائق المستهدفة.'}
          </p>
        </div>

        {isCenterAdmin ? (
          <VisibilityModeToggle
            mode={visibilityMode}
            onChange={setVisibilityMode}
          />
        ) : null}
      </div>

      {dashboardQuery.isLoading ? (
        <LoadingSkeleton variant="cards" count={4} />
      ) : dashboardQuery.isError || !data ? (
        <EmptyStateCard
          icon={FileCheck2}
          titleAr="تعذر تحميل لوحة متابعة البرنامج"
          descriptionAr={
            dashboardQuery.error instanceof ApiClientError
              ? dashboardQuery.error.messageAr
              : 'حدث خطأ أثناء تحميل بيانات البرنامج.'
          }
          actionLabelAr="إعادة المحاولة"
          onAction={() => void dashboardQuery.refetch()}
        />
      ) : (
        <>
          <DashboardKpiStrip
            summary={data.summary}
            completionLabelAr="نسبة جاهزية البرنامج"
          />

          <StatusCountsStrip summary={data.summary} />

          <StatusDistributionChart
            summary={data.summary}
            titleAr="توزيع حالات وثائق البرنامج"
          />

          <section className="qms-card overflow-hidden">
            <div className="border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
              <h2 className="text-base font-bold text-navy-dark lg:text-lg">
                مصفوفة وثائق البرنامج
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                جميع الأحداث والوثائق المستهدفة لهذا البرنامج الأكاديمي وحالتها
                التنفيذية.
              </p>
            </div>

            {data.documentMatrix.length === 0 ? (
              <div className="p-6">
                <EmptyStateCard
                  icon={FileCheck2}
                  titleAr="لا توجد وثائق مطلوبة لهذا البرنامج"
                  descriptionAr="لم يتم ربط هذا البرنامج بأي أحداث رفع في النطاق الحالي."
                />
              </div>
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full border-collapse text-start">
                    <thead>
                      <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                        <th className="px-4 py-3 text-start">الوثيقة / الحدث</th>
                        <th className="px-4 py-3 text-start">التصنيف</th>
                        <th className="px-4 py-3 text-start">الأولوية</th>
                        <th className="px-4 py-3 text-start">الحالة والإصدار</th>
                        {isCenterAdmin ? (
                          <th className="px-4 py-3 text-start">المراجع المسند</th>
                        ) : null}
                        <th className="px-4 py-3 text-start">الاستحقاق</th>
                        <th className="px-4 py-3 text-start">آخر رفع</th>
                        <th className="px-4 py-3 text-end">الإجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.documentMatrix.map((row) => (
                        <tr
                          key={row.submissionId}
                          className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                        >
                          <td className="px-4 py-3 font-semibold text-navy-dark">
                            {row.eventTitleAr}
                          </td>
                          <td className="px-4 py-3 text-xs text-[#475569]">
                            {row.documentCategoryAr}
                          </td>
                          <td className="px-4 py-3">
                            <EventPriorityBadge priority={row.priority} />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge
                                status={row.status}
                                isOverdue={row.isOverdue}
                              />
                              {row.currentVersionNumber > 0 ? (
                                <BidiText className="rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                                  v{row.currentVersionNumber}
                                </BidiText>
                              ) : null}
                            </div>
                          </td>
                          {isCenterAdmin ? (
                            <td className="px-4 py-3 text-xs text-navy-dark">
                              {row.assignedReviewer
                                ? row.assignedReviewer.fullNameAr
                                : 'غير مسند'}
                            </td>
                          ) : null}
                          <td className="tabular-nums px-4 py-3 text-xs text-[#475569]">
                            {formatArabicDateTime(row.dueDate)}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-xs text-[#475569]">
                            {formatArabicDateTime(row.lastUploadedAt)}
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Link to={`/submissions/${row.submissionId}`}>
                              <Button type="button" variant="secondary" size="sm">
                                فتح التسليم
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 p-3 md:hidden">
                  {data.documentMatrix.map((row) => (
                    <div
                      key={row.submissionId}
                      className="rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-navy-dark">
                          {row.eventTitleAr}
                        </span>
                        <StatusBadge
                          status={row.status}
                          isOverdue={row.isOverdue}
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                        <EventPriorityBadge priority={row.priority} />
                        <span>{row.documentCategoryAr}</span>
                        {row.currentVersionNumber > 0 ? (
                          <BidiText className="rounded bg-navy-tint px-2 py-0.5 font-bold text-navy">
                            v{row.currentVersionNumber}
                          </BidiText>
                        ) : null}
                      </div>
                      <div className="mt-2 space-y-1 text-xs text-[#475569]">
                        <p className="tabular-nums">
                          الاستحقاق: {formatArabicDateTime(row.dueDate)}
                        </p>
                        {isCenterAdmin ? (
                          <p>
                            المراجع:{' '}
                            {row.assignedReviewer
                              ? row.assignedReviewer.fullNameAr
                              : 'غير مسند'}
                          </p>
                        ) : null}
                      </div>
                      <div className="mt-3 border-t border-[#f1f5f9] pt-2.5">
                        <Link
                          to={`/submissions/${row.submissionId}`}
                          className="block"
                        >
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="w-full"
                          >
                            فتح تفاصيل التسليم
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
