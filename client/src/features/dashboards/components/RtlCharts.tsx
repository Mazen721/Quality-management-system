import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  type DashboardSummaryCountsDto,
} from '@qms/shared';

const CAIRO_AXIS_STYLE = {
  fontFamily: 'Cairo, sans-serif',
  fontSize: 12,
  fill: '#475569',
};

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

interface CustomRtlTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: readonly TooltipEntry[];
  suffix?: string;
}

function CustomRtlTooltip({
  active,
  label,
  payload,
  suffix = '',
}: CustomRtlTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div
      dir="rtl"
      className="rounded-[10px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs shadow-card-hover"
      style={{ fontFamily: 'Cairo, sans-serif' }}
    >
      {label !== undefined && label !== '' ? (
        <p className="mb-1 font-bold text-navy-dark">{label}</p>
      ) : null}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={`${entry.name ?? idx}`} className="flex items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: entry.color ?? '#122f4a' }}
            />
            <span className="text-[#475569]">{entry.name}:</span>
            <span className="tabular-nums font-bold text-navy-dark">
              {entry.value}
              {suffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function EmptyChartNotice() {
  return (
    <div className="flex h-[240px] flex-col items-center justify-center gap-2 rounded-[10px] bg-surface-muted px-4 text-center">
      <BarChart3 className="h-8 w-8 text-[#94a3b8]" aria-hidden="true" />
      <p className="text-sm font-semibold text-[#475569]">
        لا توجد بيانات كافية لعرض الرسم البياني
      </p>
    </div>
  );
}

export interface StatusDistributionChartProps {
  summary: DashboardSummaryCountsDto;
  titleAr?: string;
  centerCaptionAr?: string;
}

const STATUS_CHART_PALETTE = [
  {
    key: 'finallyApprovedCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.FINALLY_APPROVED],
    color: '#122f4a',
  },
  {
    key: 'reviewedCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.REVIEWED],
    color: '#15803d',
  },
  {
    key: 'underReviewCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.UNDER_REVIEW],
    color: '#1d4568',
  },
  {
    key: 'uploadedReadyCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.UPLOADED_READY],
    color: '#c9a227',
  },
  {
    key: 'needsModificationCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.NEEDS_MODIFICATION],
    color: '#ea580c',
  },
  {
    key: 'rejectedCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.REJECTED],
    color: '#b91c1c',
  },
  {
    key: 'requiredCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.REQUIRED],
    color: '#94a3b8',
  },
  {
    key: 'cancelledCount' as const,
    labelAr: SUBMISSION_STATUS_LABELS_AR[SUBMISSION_STATUSES.CANCELLED],
    color: '#cbd5e1',
  },
] as const;

export function StatusDistributionChart({
  summary,
  titleAr = 'توزيع حالات التسليم',
  centerCaptionAr = 'ملف في الجامعة',
}: StatusDistributionChartProps) {
  const segments = STATUS_CHART_PALETTE.map((item) => ({
    name: item.labelAr,
    value: summary[item.key],
    color: item.color,
  })).filter((item) => item.value > 0);

  return (
    <div className="qms-card p-4 lg:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-navy-dark lg:text-lg">
          {titleAr}
        </h2>
        <span className="tabular-nums rounded-full bg-navy-tint px-2.5 py-0.5 text-xs font-bold text-navy">
          الإجمالي: {summary.totalSlots}
        </span>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
        الدايرة متقسمة على حسب الملفات واقفة فين دلوقتي — كل لون = حالة، وتحت
        الرسمة مكتوب اسم كل حالة وعدد ملفاتها.
      </p>

      {segments.length === 0 ? (
        <EmptyChartNotice />
      ) : (
        <div className="space-y-4">
          <div className="relative h-[220px] w-full">
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="tabular-nums text-3xl font-extrabold text-navy">
                {summary.totalSlots}
              </span>
              <span className="text-[0.6875rem] font-bold text-[#64748b]">
                {centerCaptionAr}
              </span>
            </div>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={segments}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  isAnimationActive={false}
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={2}
                >
                  {segments.map((segment) => (
                    <Cell key={segment.name} fill={segment.color} />
                  ))}
                </Pie>
                <Tooltip content={<CustomRtlTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2 border-t border-[#e2e8f0] pt-3">
            {segments.map((segment) => (
              <div
                key={segment.name}
                className="flex items-center gap-1.5 text-xs text-navy-dark"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: segment.color }}
                />
                <span className="font-medium text-[#475569]">{segment.name}:</span>
                <span className="tabular-nums font-bold">{segment.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export interface ComparisonBarItem {
  nameAr: string;
  completionRate: number;
  finallyApprovedCount: number;
  bottlenecksCount: number;
}

export interface ComparisonBarChartProps {
  items: readonly ComparisonBarItem[];
  titleAr: string;
  subtitleAr?: string;
}

export function ComparisonBarChart({
  items,
  titleAr,
  subtitleAr,
}: ComparisonBarChartProps) {
  const chartData = items.slice(0, 8).map((item) => ({
    name:
      item.nameAr.length > 16 ? `${item.nameAr.slice(0, 15)}…` : item.nameAr,
    fullName: item.nameAr,
    completionRate: item.completionRate,
  }));

  const hasMeaningfulData = items.some(
    (item) =>
      item.completionRate > 0 ||
      item.finallyApprovedCount > 0 ||
      item.bottlenecksCount > 0,
  );

  return (
    <div className="qms-card p-4 lg:p-5">
      <div className="mb-3">
        <h2 className="text-base font-bold text-navy-dark lg:text-lg">
          {titleAr}
        </h2>
        {subtitleAr ? (
          <p className="mt-0.5 text-xs text-[#475569]">{subtitleAr}</p>
        ) : null}
      </div>

      {chartData.length === 0 || !hasMeaningfulData ? (
        <EmptyChartNotice />
      ) : (
        <div className="space-y-3">
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 8, left: 8, bottom: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={CAIRO_AXIS_STYLE}
                  interval={0}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  orientation="right"
                  domain={[0, 100]}
                  tick={CAIRO_AXIS_STYLE}
                  tickLine={false}
                  axisLine={false}
                  unit="%"
                />
                <Tooltip content={<CustomRtlTooltip suffix="%" />} />
                <Bar
                  dataKey="completionRate"
                  name="نسبة الإنجاز"
                  fill="#122f4a"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={38}
                >
                  {chartData.map((entry, idx) => (
                    <Cell
                      key={entry.fullName}
                      fill={idx % 2 === 0 ? '#122f4a' : '#c9a227'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 border-t border-[#e2e8f0] pt-3 text-xs text-[#475569]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-navy" />
              <span>نسبة الإنجاز والاعتماد النهائي (%)</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
