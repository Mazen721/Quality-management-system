import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderCheck,
  TrendingUp,
} from 'lucide-react';
import {
  SUBMISSION_STATUS_BADGE_MAP,
  SUBMISSION_STATUS_VALUES,
  type DashboardSummaryCountsDto,
  type DashboardVisibilityMode,
} from '@qms/shared';
import { cn } from '@/lib/cn';
import { KpiStatCard } from './KpiStatCard';

export function VisibilityModeToggle({
  mode,
  onChange,
}: {
  mode: DashboardVisibilityMode;
  onChange: (nextMode: DashboardVisibilityMode) => void;
}) {
  return (
    <div
      role="group"
      aria-label="تبديل نطاق عرض الأحداث"
      className="inline-flex w-full flex-wrap rounded-[10px] border border-[#cbd5e1] bg-white p-1 sm:w-auto"
    >
      <button
        type="button"
        onClick={() => onChange('published')}
        className={cn(
          'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-initial lg:min-h-[38px]',
          mode === 'published'
            ? 'bg-navy text-white'
            : 'text-[#475569] hover:bg-canvas hover:text-navy-dark',
        )}
      >
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        <span>الأحداث المنشورة</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('staged')}
        className={cn(
          'inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors sm:flex-initial lg:min-h-[38px]',
          mode === 'staged'
            ? 'bg-gold font-bold text-navy-dark'
            : 'text-[#475569] hover:bg-canvas hover:text-navy-dark',
        )}
      >
        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        <span>المسودات غير الظاهرة</span>
      </button>
    </div>
  );
}

export function DashboardKpiStrip({
  summary,
  completionLabelAr = 'نسبة الإنجاز العام',
}: {
  summary: DashboardSummaryCountsDto;
  completionLabelAr?: string;
}) {
  const bottlenecksTotal =
    summary.needsModificationCount + summary.rejectedCount;
  const inProgressTotal =
    summary.uploadedReadyCount +
    summary.underReviewCount +
    summary.reviewedCount;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiStatCard
        labelAr={completionLabelAr}
        value={`${summary.completionRate}%`}
        sublabelAr={`${summary.finallyApprovedCount} من أصل ${summary.activeSlots} تسليماً نشطاً`}
        icon={TrendingUp}
        accent="gold"
      />
      <KpiStatCard
        labelAr="قيد المتابعة والمراجعة"
        value={inProgressTotal}
        sublabelAr={`بانتظار الرفع: ${summary.requiredCount}`}
        icon={FolderCheck}
        accent="navy"
      />
      <KpiStatCard
        labelAr="المعتمد نهائياً"
        value={summary.finallyApprovedCount}
        sublabelAr={`إجمالي المواقع المستهدفة: ${summary.totalSlots}`}
        icon={CheckCircle2}
        accent="success"
      />
      <KpiStatCard
        labelAr="متأخرات وتعديلات"
        value={summary.overdueCount}
        sublabelAr={`تعديل أو مرفوض: ${bottlenecksTotal}`}
        icon={AlertTriangle}
        accent={summary.overdueCount > 0 ? 'danger' : 'navy'}
      />
    </div>
  );
}

export function StatusCountsStrip({
  summary,
}: {
  summary: DashboardSummaryCountsDto;
}) {
  const countMap = {
    REQUIRED: summary.requiredCount,
    UPLOADED_READY: summary.uploadedReadyCount,
    UNDER_REVIEW: summary.underReviewCount,
    REVIEWED: summary.reviewedCount,
    NEEDS_MODIFICATION: summary.needsModificationCount,
    REJECTED: summary.rejectedCount,
    CANCELLED: summary.cancelledCount,
    FINALLY_APPROVED: summary.finallyApprovedCount,
  } as const;

  return (
    <div className="qms-card p-3.5 lg:p-4">
      <div className="flex flex-wrap items-center gap-2">
        {SUBMISSION_STATUS_VALUES.map((status) => {
          const spec = SUBMISSION_STATUS_BADGE_MAP[status];
          return (
            <div
              key={status}
              className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold"
              style={{
                backgroundColor: spec.backgroundColor,
                color: spec.textColor,
                borderColor: spec.borderColor,
                borderStyle: spec.dashedBorder ? 'dashed' : 'solid',
              }}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: spec.dotColor }}
              />
              <span>{spec.labelAr}</span>
              <span className="tabular-nums font-extrabold">
                {countMap[status]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
