import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_STATUS_VALUES,
  USER_ROLE_VALUES,
} from '@qms/shared';
import { BrandLogoSlot } from '@/components/shared/BrandLogoSlot';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { getMobileDockItems } from '@/lib/navigation';

afterEach(() => {
  cleanup();
});

describe('Phase 1 client DESIGN.md primitives and navigation contracts', () => {
  it.each(SUBMISSION_STATUS_VALUES)(
    'StatusBadge renders exact Arabic label for %s',
    (status) => {
      render(<StatusBadge status={status} />);
      expect(
        screen.getByText(SUBMISSION_STATUS_LABELS_AR[status]),
      ).toBeTruthy();
    },
  );

  it('StatusBadge switches REQUIRED badge token to review_due when overdue', () => {
    const { container } = render(
      <StatusBadge status={SUBMISSION_STATUSES.REQUIRED} isOverdue />,
    );
    const badge = container.querySelector('.status-badge');
    expect(badge?.getAttribute('data-token')).toBe('review_due');
    expect(badge?.textContent).toContain('مطلوب');
  });

  it('BrandLogoSlot leaves an empty slot with zero fallback icons when asset is missing or errors', () => {
    const { container: missingContainer } = render(
      <BrandLogoSlot src={null} />,
    );
    expect(missingContainer.querySelector('img')).toBeNull();
    expect(missingContainer.querySelector('svg')).toBeNull();
    expect(missingContainer.textContent).toBe('');

    const { container: errorContainer } = render(
      <BrandLogoSlot src="/broken-logo.png" />,
    );
    const img = errorContainer.querySelector('img');
    expect(img).not.toBeNull();
    if (img) {
      fireEvent.error(img);
    }
    expect(errorContainer.querySelector('img')).toBeNull();
    expect(errorContainer.querySelector('svg')).toBeNull();
    expect(errorContainer.textContent).toBe('');
  });

  it.each(USER_ROLE_VALUES)(
    'Mobile Bottom Dock caps destinations at <= 5 items for role %s',
    (role) => {
      const dockItems = getMobileDockItems(role);
      expect(dockItems.length).toBeGreaterThan(0);
      expect(dockItems.length).toBeLessThanOrEqual(5);
    },
  );
});
