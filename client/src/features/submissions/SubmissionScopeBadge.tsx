import {
  INACTIVE_REVIEWER_ALERT_LABEL_AR,
  SUBMISSION_TARGET_TYPES,
  type SubmissionTargetType,
} from '@qms/shared';

export function SubmissionTargetBadge({
  targetType,
  programNameAr,
}: {
  targetType: SubmissionTargetType;
  programNameAr?: string | null;
}) {
  const label =
    targetType === SUBMISSION_TARGET_TYPES.PROGRAM
      ? `طلب على مستوى البرنامج${programNameAr ? ` — ${programNameAr}` : ''}`
      : 'طلب على مستوى الكلية';

  return (
    <span className="inline-flex max-w-full items-center rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
      <span className="truncate">{label}</span>
    </span>
  );
}

export function InactiveReviewerAlertBadge() {
  return (
    <span
      className="status-badge"
      style={{
        backgroundColor: '#ffe4e6',
        color: '#881337',
        borderColor: '#fda4af',
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: '#e11d48' }}
      />
      <span>{INACTIVE_REVIEWER_ALERT_LABEL_AR}</span>
    </span>
  );
}
