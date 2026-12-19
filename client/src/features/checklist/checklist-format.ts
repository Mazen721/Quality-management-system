import {
  CHECKLIST_STATUSES,
  checklistDeadlineState,
  type ChecklistCountsDto,
  type ChecklistSlotDto,
  type ChecklistStatus,
} from '@qms/shared';

const CHECKLIST_DATE_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

export function formatChecklistDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return CHECKLIST_DATE_FORMATTER.format(date);
}

const CHECKLIST_DATETIME_FORMATTER = new Intl.DateTimeFormat('ar-EG', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

export function formatChecklistDateTime(
  iso: string | null | undefined,
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return CHECKLIST_DATETIME_FORMATTER.format(date);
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


/** Status filter chips on the faculty page (extras round). */
export type ChecklistStatusFilter = 'ALL' | ChecklistStatus;

export const CHECKLIST_FILTER_OPTIONS: ReadonlyArray<{
  value: ChecklistStatusFilter;
  labelAr: string;
}> = [
  { value: 'ALL', labelAr: 'الكل' },
  { value: CHECKLIST_STATUSES.MISSING, labelAr: 'ناقص' },
  { value: CHECKLIST_STATUSES.WAITING_REVIEW, labelAr: 'مستني مراجعة' },
  { value: CHECKLIST_STATUSES.NEEDS_MODIFICATION, labelAr: 'محتاج تعديل' },
  { value: CHECKLIST_STATUSES.APPROVED, labelAr: 'معتمد' },
];

/**
 * Counts per filter over counted slots only — the university plan slot
 * is not part of any status count, and it stays visible under «الكل»
 * only (it has no faculty status to filter by).
 */
export function checklistFilterCounts(
  slots: readonly ChecklistSlotDto[],
): Record<ChecklistStatusFilter, number> {
  const counted = slots.filter((slot) => slot.countedInPercentage);
  return {
    ALL: counted.length,
    [CHECKLIST_STATUSES.MISSING]: counted.filter(
      (slot) => slot.status === CHECKLIST_STATUSES.MISSING,
    ).length,
    [CHECKLIST_STATUSES.WAITING_REVIEW]: counted.filter(
      (slot) => slot.status === CHECKLIST_STATUSES.WAITING_REVIEW,
    ).length,
    [CHECKLIST_STATUSES.NEEDS_MODIFICATION]: counted.filter(
      (slot) => slot.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION,
    ).length,
    [CHECKLIST_STATUSES.APPROVED]: counted.filter(
      (slot) => slot.status === CHECKLIST_STATUSES.APPROVED,
    ).length,
  };
}

export function filterChecklistSlots(
  slots: readonly ChecklistSlotDto[],
  filter: ChecklistStatusFilter,
): ChecklistSlotDto[] {
  if (filter === 'ALL') return [...slots];
  return slots.filter(
    (slot) => slot.countedInPercentage && slot.status === filter,
  );
}

/**
 * Deadline badge text/style for one slot; null when the item has no
 * deadline (the common case — deadlines are optional). Red only for
 * missing / needs-modification past the date; waiting-review past the
 * date reads neutral; approved never alarms.
 */
export function deadlineBadge(slot: ChecklistSlotDto): {
  labelAr: string;
  className: string;
} | null {
  if (!slot.deadlineAt || slot.isUniversityPlan) return null;
  const { state, daysRemaining } = checklistDeadlineState({
    deadlineAt: slot.deadlineAt,
    status: slot.status,
  });
  const dateAr = formatChecklistDate(slot.deadlineAt);
  switch (state) {
    case 'overdue':
      return {
        labelAr: `الموعد النهائي ${dateAr} — متأخر ${Math.abs(daysRemaining ?? 0)} يوم`,
        className: 'bg-[#ffe4e6] text-[#be123c]',
      };
    case 'due-today':
      return {
        labelAr: `الموعد النهائي النهارده (${dateAr})`,
        className: 'bg-[#fef3c7] text-[#b45309]',
      };
    case 'due-soon':
      return {
        labelAr: `الموعد النهائي ${dateAr} — باقي ${daysRemaining} يوم`,
        className: 'bg-[#fef3c7] text-[#b45309]',
      };
    case 'waiting-review':
      return {
        labelAr: `الموعد النهائي ${dateAr} — مستني مراجعة المركز`,
        className: 'bg-[#e8edf3] text-[#475569]',
      };
    case 'approved':
      return {
        labelAr: `الموعد النهائي ${dateAr}`,
        className: 'bg-[#e8edf3] text-[#64748b]',
      };
    default:
      return {
        labelAr: `الموعد النهائي ${dateAr} — باقي ${daysRemaining} يوم`,
        className: 'bg-[#e3ecf7] text-navy',
      };
  }
}
