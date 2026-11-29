import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  GraduationCap,
  MessageSquareText,
} from 'lucide-react';
import {
  USER_ROLES,
  type DashboardVisibilityMode,
  type FacultyDashboardDto,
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
import { cn } from '@/lib/cn';
import {
  DashboardKpiStrip,
  StatusCountsStrip,
  VisibilityModeToggle,
} from './components/DashboardShared';
import {
  ComparisonBarChart,
  StatusDistributionChart,
} from './components/RtlCharts';

type SummaryViewMode = 'combined' | 'faculty' | 'program';

export function FacultyDashboardPage({
  facultyIdProp,
}: {
  facultyIdProp?: string;
}) {
  const { facultyId: routeFacultyId } = useParams<{ facultyId: string }>();
  const { user } = useAuth();
  const isCenterAdmin = user?.role === USER_ROLES.CENTER_ADMIN;

  const targetFacultyId =
    facultyIdProp ?? routeFacultyId ?? user?.faculty?.id ?? '';

  const [visibilityMode, setVisibilityMode] =
    useState<DashboardVisibilityMode>('published');
  const [summaryScope, setSummaryScope] = useState<SummaryViewMode>('combined');

  const dashboardQuery = useQuery({
    queryKey: [
      'dashboards',
      'faculty',
      targetFacultyId,
      isCenterAdmin ? visibilityMode : 'published',
    ],
    enabled: Boolean(targetFacultyId),
    queryFn: async () => {
      const modeQuery = isCenterAdmin
        ? `?visibilityMode=${visibilityMode}`
        : '';
      const res = await apiRequest<FacultyDashboardDto>(
        `/dashboards/faculties/${targetFacultyId}${modeQuery}`,
      );
      return res.data;
    },
  });

  if (!targetFacultyId) {
    return (
      <EmptyStateCard
        icon={GraduationCap}
        titleAr="لا توجد كلية مرتبطة بالحساب"
        descriptionAr="يرجى مراجعة مسؤول النظام لربط الحساب بالكلية المعنية."
      />
    );
  }

  const data = dashboardQuery.data;
  const activeSummary = data
    ? summaryScope === 'faculty'
      ? data.facultyLevelSummary
      : summaryScope === 'program'
        ? data.programLevelSummary
        : data.combinedSummary
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {isCenterAdmin ? (
            <Link
              to="/"
              className="mb-1.5 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-navy hover:underline lg:min-h-0"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>العودة إلى لوحة الجامعة</span>
            </Link>
          ) : null}
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            {data ? `لوحة متابعة ${data.faculty.nameAr}` : 'لوحة متابعة مستوى الكلية'}
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            متابعة التزام الكلية وبرامجها الأكاديمية وقائمة الإجراءات العاجلة
            وأحدث ملاحظات المراجعة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCenterAdmin ? (
            <VisibilityModeToggle
              mode={visibilityMode}
              onChange={setVisibilityMode}
            />
          ) : null}
        </div>
      </div>

      {dashboardQuery.isLoading ? (
        <LoadingSkeleton variant="cards" count={4} />
      ) : dashboardQuery.isError || !data || !activeSummary ? (
        <EmptyStateCard
          icon={GraduationCap}
          titleAr="تعذر تحميل لوحة متابعة الكلية"
          descriptionAr={
            dashboardQuery.error instanceof ApiClientError
              ? dashboardQuery.error.messageAr
              : 'حدث خطأ أثناء تحميل مؤشرات الكلية.'
          }
          actionLabelAr="إعادة المحاولة"
          onAction={() => void dashboardQuery.refetch()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#e2e8f0] bg-white p-2">
            <span className="px-2 text-xs font-bold text-[#475569]">
              نطاق الإجماليات المعروضة:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['combined', 'الإجمالي الموحد'],
                  ['faculty', 'مستوى الكلية فقط'],
                  ['program', 'مستوى البرامج فقط'],
                ] as const
              ).map(([value, labelAr]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSummaryScope(value)}
                  className={cn(
                    'min-h-[44px] rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors lg:min-h-[36px]',
                    summaryScope === value
                      ? 'bg-navy text-white'
                      : 'bg-surface-muted text-[#475569] hover:bg-navy-tint hover:text-navy-dark',
                  )}
                >
                  {labelAr}
                </button>
              ))}
            </div>
          </div>

          <DashboardKpiStrip
            summary={activeSummary}
            completionLabelAr="نسبة إنجاز الكلية"
          />

          <StatusCountsStrip summary={activeSummary} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <StatusDistributionChart summary={activeSummary} />
            <ComparisonBarChart
              titleAr="مقارنة جاهزية البرامج الأكاديمية"
              subtitleAr="نسبة الاعتماد النهائي لكل برنامج أكاديمي بالكلية"
              items={data.programComparison.map((p) => ({
                nameAr: p.nameAr,
                completionRate: p.readinessScore,
                finallyApprovedCount: p.finallyApprovedCount,
                bottlenecksCount: p.bottlenecksCount,
              }))}
            />
          </div>

          <section className="qms-card overflow-hidden">
            <div className="border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
              <h2 className="text-base font-bold text-navy-dark lg:text-lg">
                مقارنة البرامج الأكاديمية بالكلية
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                اضغط على أي برنامج لفتح لوحة متابعة مستوى البرنامج ومصفوفة وثائقه.
              </p>
            </div>

            {data.programComparison.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#475569]">
                لا توجد برامج أكاديمية نشطة مسجلة لهذه الكلية.
              </div>
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full border-collapse text-start">
                    <thead>
                      <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                        <th className="px-4 py-3 text-start">البرنامج الأكاديمي</th>
                        <th className="px-4 py-3 text-start">الدرجة</th>
                        <th className="px-4 py-3 text-start">التسليمات النشطة</th>
                        <th className="px-4 py-3 text-start">قيد المراجعة</th>
                        <th className="px-4 py-3 text-start">تعديل / مرفوض</th>
                        <th className="px-4 py-3 text-start">معتمد نهائياً</th>
                        <th className="px-4 py-3 text-start">متأخر</th>
                        <th className="px-4 py-3 text-start">نسبة الجاهزية</th>
                        <th className="px-4 py-3 text-end">التفاصيل</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.programComparison.map((prog) => (
                        <tr
                          key={prog.programId}
                          className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                        >
                          <td className="px-4 py-3">
                            <div className="font-semibold text-navy-dark">
                              {prog.nameAr}
                            </div>
                            <BidiText className="text-xs text-[#64748b]">
                              {prog.code}
                            </BidiText>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#475569]">
                            {prog.degreeTypeAr}
                          </td>
                          <td className="tabular-nums px-4 py-3">
                            {prog.activeSlots}
                          </td>
                          <td className="tabular-nums px-4 py-3">
                            {prog.uploadedOrInReview}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-semibold text-[#9a3412]">
                            {prog.bottlenecksCount}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-bold text-[#14532d]">
                            {prog.finallyApprovedCount}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-bold text-[#991b1b]">
                            {prog.overdueCount}
                          </td>
                          <td className="tabular-nums px-4 py-3 font-extrabold text-navy">
                            {prog.readinessScore}%
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Link to={`/dashboards/programs/${prog.programId}`}>
                              <Button type="button" variant="secondary" size="sm">
                                لوحة البرنامج
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 p-3 md:hidden">
                  {data.programComparison.map((prog) => (
                    <div
                      key={prog.programId}
                      className="rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-navy-dark">{prog.nameAr}</p>
                          <p className="text-xs text-[#475569]">
                            {prog.degreeTypeAr}
                          </p>
                        </div>
                        <span className="tabular-nums rounded-full bg-gold-tint px-2.5 py-0.5 text-xs font-extrabold text-navy-dark">
                          {prog.readinessScore}%
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#475569]">
                        <span>
                          معتمد:{' '}
                          <strong className="tabular-nums text-[#14532d]">
                            {prog.finallyApprovedCount} / {prog.activeSlots}
                          </strong>
                        </span>
                        <span>
                          متأخر:{' '}
                          <strong className="tabular-nums text-[#991b1b]">
                            {prog.overdueCount}
                          </strong>
                        </span>
                      </div>
                      <div className="mt-3 border-t border-[#f1f5f9] pt-2.5">
                        <Link
                          to={`/dashboards/programs/${prog.programId}`}
                          className="block"
                        >
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="w-full"
                          >
                            فتح لوحة البرنامج
                          </Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="qms-card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
                <AlertTriangle
                  className="h-5 w-5 text-[#b45309]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-navy-dark">
                  قائمة الإجراءات المعلقة والعاجلة
                </h2>
              </div>

              {data.pendingActionItems.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#475569]">
                  لا توجد تسليمات معلقة أو متأخرة تتطلب إجراءً حالياً.
                </div>
              ) : (
                <div className="divide-y divide-[#e2e8f0]">
                  {data.pendingActionItems.map((item) => (
                    <Link
                      key={item.submissionId}
                      to={`/submissions/${item.submissionId}`}
                      className="block p-4 transition-colors hover:bg-canvas"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-bold text-navy">
                          {item.eventTitleAr}
                        </span>
                        <StatusBadge
                          status={item.status}
                          isOverdue={item.isOverdue}
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                        <EventPriorityBadge priority={item.priority} />
                        <span>
                          {item.programNameAr
                            ? `برنامج: ${item.programNameAr}`
                            : 'على مستوى الكلية'}
                        </span>
                        <span className="tabular-nums">
                          الاستحقاق: {formatArabicDateTime(item.dueDate)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="qms-card overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
                <MessageSquareText
                  className="h-5 w-5 text-navy"
                  aria-hidden="true"
                />
                <h2 className="text-base font-bold text-navy-dark">
                  أحدث ملاحظات المراجعة والتحديثات
                </h2>
              </div>

              {data.recentNotes.length === 0 ? (
                <div className="p-6 text-center text-sm text-[#475569]">
                  لا توجد ملاحظات أو تحديثات مسجلة في النطاق الحالي.
                </div>
              ) : (
                <div className="divide-y divide-[#e2e8f0]">
                  {data.recentNotes.map((note) => (
                    <Link
                      key={note.id}
                      to={`/submissions/${note.submissionId}`}
                      className="block p-4 transition-colors hover:bg-canvas"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-navy">
                          {note.eventSummaryAr}
                        </span>
                        <span className="tabular-nums text-[0.75rem] text-[#64748b]">
                          {formatArabicDateTime(note.createdAt)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-[#475569]">
                        {note.eventTitleAr}
                        {note.programNameAr ? ` — ${note.programNameAr}` : ''}
                      </p>
                      {note.contentAr ? (
                        <p className="mt-2 rounded-[8px] border border-[#e2e8f0] border-s-[3px] border-s-gold bg-surface-muted px-3 py-2 text-xs text-navy-dark">
                          {note.contentAr}
                        </p>
                      ) : null}
                      <p className="mt-1.5 text-[0.75rem] text-[#64748b]">
                        {note.authorNameAr} ({note.authorJobTitleAr})
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
