import {
  OVERDUE_BADGE_SPEC,
  resolveSubmissionStatusBadge,
  type StatusBadgeTokenSpec,
  type SubmissionStatus,
} from '@qms/shared';
import { cn } from '@/lib/cn';

export interface StatusBadgeProps {
  status?: SubmissionStatus;
  isOverdue?: boolean;
  overdueOnly?: boolean;
  className?: string;
}

export function StatusBadge({
  status,
  isOverdue = false,
  overdueOnly = false,
  className,
}: StatusBadgeProps) {
  let spec: StatusBadgeTokenSpec;

  if (overdueOnly || !status) {
    spec = OVERDUE_BADGE_SPEC;
  } else {
    spec = resolveSubmissionStatusBadge(status, isOverdue);
  }

  return (
    <span
      data-token={spec.tokenKey}
      className={cn('status-badge', className)}
      style={{
        backgroundColor: spec.backgroundColor,
        color: spec.textColor,
        borderColor: spec.borderColor,
        borderWidth: '1px',
        borderStyle: spec.dashedBorder ? 'dashed' : 'solid',
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: spec.dotColor }}
      />
      <span>{spec.labelAr}</span>
    </span>
  );
}
