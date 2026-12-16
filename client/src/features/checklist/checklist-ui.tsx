import {
  CHECKLIST_STATUSES,
  CHECKLIST_STATUS_LABELS_AR,
  type ChecklistCountsDto,
  type ChecklistStatus,
} from '@qms/shared';
import { cn } from '@/lib/cn';

export function formatChecklistDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function ProgressBar({
  percentage,
  onDark = false,
}: {
  percentage: number;
  onDark?: boolean;
}) {
  return (
    <div
      className={cn(
        'h-3 overflow-hidden rounded-full',
        onDark ? 'bg-white/20' : 'bg-[#e6ebf2]',
      )}
      role="progressbar"
      aria-valuenow={percentage}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-gradient-to-l from-gold to-gold-light transition-[width] duration-500"
        style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
      />
    </div>
  );
}

const PILL_STYLES: Record<ChecklistStatus, string> = {
  [CHECKLIST_STATUSES.APPROVED]: 'bg-[#dcfce7] text-[#15803d]',
  [CHECKLIST_STATUSES.WAITING_REVIEW]: 'bg-[#fef3c7] text-[#b45309]',
  [CHECKLIST_STATUSES.NEEDS_MODIFICATION]: 'bg-[#ffe4e6] text-[#be123c]',
  [CHECKLIST_STATUSES.MISSING]: 'bg-[#e8edf3] text-[#64748b]',
};

const PILL_ICONS: Record<ChecklistStatus, string> = {
  [CHECKLIST_STATUSES.APPROVED]: '✓',
  [CHECKLIST_STATUSES.WAITING_REVIEW]: '◷',
  [CHECKLIST_STATUSES.NEEDS_MODIFICATION]: '✎',
  [CHECKLIST_STATUSES.MISSING]: '',
};

export function StatusPill({
  status,
  suffix,
}: {
  status: ChecklistStatus;
  suffix?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1 text-[13px] font-extrabold',
        PILL_STYLES[status],
      )}
    >
      {PILL_ICONS[status] ? <span aria-hidden="true">{PILL_ICONS[status]}</span> : null}
      {CHECKLIST_STATUS_LABELS_AR[status]}
      {suffix ? <span className="tabular-nums">{suffix}</span> : null}
    </span>
  );
}

export function CenterPill() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-[#e3ecf7] px-3.5 py-1 text-[13px] font-extrabold text-navy">
      من المركز
    </span>
  );
}

/** The one small hint chip on a faculty card, most urgent first. */
export function facultyHint(counts: ChecklistCountsDto): {
  labelAr: string;
  className: string;
} {
  if (counts.needsModification > 0) {
    return {
      labelAr: `محتاج تعديل ${counts.needsModification}`,
      className: 'bg-[#ffe4e6] text-[#be123c]',
    };
  }
  if (counts.missing > 0) {
    return {
      labelAr: `ناقص ${counts.missing}`,
      className: 'bg-[#ffe4e6] text-[#be123c]',
    };
  }
  if (counts.waitingReview > 0) {
    return {
      labelAr: `مستني مراجعة ${counts.waitingReview}`,
      className: 'bg-[#fef3c7] text-[#b45309]',
    };
  }
  return {
    labelAr: 'كل البنود معتمدة',
    className: 'bg-[#dcfce7] text-[#15803d]',
  };
}

export function CountsLine({ counts }: { counts: ChecklistCountsDto }) {
  return (
    <p className="text-sm font-bold text-[#64748b]">
      معتمد{' '}
      <b className="tabular-nums text-navy-dark">
        {counts.approved} من {counts.total}
      </b>{' '}
      بند · مرفوع{' '}
      <b className="tabular-nums text-navy-dark">
        {counts.uploaded} من {counts.total}
      </b>
    </p>
  );
}
