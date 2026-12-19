import type { ChecklistCountsDto } from '@qms/shared';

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

