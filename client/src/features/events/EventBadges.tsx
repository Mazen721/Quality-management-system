import {
  DESIGN_BADGE_TOKENS,
  EVENT_CLOSURE_LABELS_AR,
  EVENT_PRIORITIES,
  EVENT_PRIORITY_LABELS_AR,
  EVENT_VISIBILITY_LABELS_AR,
  type EventPriority,
  type StatusBadgeTokenSpec,
} from '@qms/shared';

function PillBadge({
  token,
  labelAr,
}: {
  token: Omit<StatusBadgeTokenSpec, 'labelAr'>;
  labelAr: string;
}) {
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
      <span>{labelAr}</span>
    </span>
  );
}

const PRIORITY_TOKEN_MAP: Record<
  EventPriority,
  Omit<StatusBadgeTokenSpec, 'labelAr'>
> = {
  [EVENT_PRIORITIES.NORMAL]: DESIGN_BADGE_TOKENS.draft,
  [EVENT_PRIORITIES.IMPORTANT]: DESIGN_BADGE_TOKENS.pending_review,
  [EVENT_PRIORITIES.URGENT]: DESIGN_BADGE_TOKENS.review_due,
};

export function EventPriorityBadge({ priority }: { priority: EventPriority }) {
  return (
    <PillBadge
      token={PRIORITY_TOKEN_MAP[priority]}
      labelAr={EVENT_PRIORITY_LABELS_AR[priority]}
    />
  );
}

export function EventVisibilityBadge({ isVisible }: { isVisible: boolean }) {
  return (
    <PillBadge
      token={isVisible ? DESIGN_BADGE_TOKENS.approved : DESIGN_BADGE_TOKENS.draft}
      labelAr={
        isVisible
          ? EVENT_VISIBILITY_LABELS_AR.VISIBLE
          : EVENT_VISIBILITY_LABELS_AR.HIDDEN
      }
    />
  );
}

export function EventClosureBadge({ isClosed }: { isClosed: boolean }) {
  return (
    <PillBadge
      token={isClosed ? DESIGN_BADGE_TOKENS.archived : DESIGN_BADGE_TOKENS.in_audit}
      labelAr={
        isClosed ? EVENT_CLOSURE_LABELS_AR.CLOSED : EVENT_CLOSURE_LABELS_AR.OPEN
      }
    />
  );
}
