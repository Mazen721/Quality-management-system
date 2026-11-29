import { DESIGN_BADGE_TOKENS } from '@qms/shared';

export interface ActiveStateBadgeProps {
  isActive: boolean;
  activeLabelAr?: string;
  inactiveLabelAr?: string;
}

export function ActiveStateBadge({
  isActive,
  activeLabelAr = 'نشط',
  inactiveLabelAr = 'معطل',
}: ActiveStateBadgeProps) {
  const token = isActive
    ? DESIGN_BADGE_TOKENS.approved
    : DESIGN_BADGE_TOKENS.archived;

  return (
    <span
      className="status-badge"
      style={{
        backgroundColor: token.backgroundColor,
        color: token.textColor,
        borderColor: token.borderColor,
        borderWidth: '1px',
        borderStyle: token.dashedBorder ? 'dashed' : 'solid',
      }}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: token.dotColor }}
      />
      <span>{isActive ? activeLabelAr : inactiveLabelAr}</span>
    </span>
  );
}
