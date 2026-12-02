import { describe, expect, it } from 'vitest';
import { USER_ROLES, type UserRole } from '@qms/shared';
import {
  getDesktopNavItems,
  getMobileDockItems,
  getSecondaryMoreLinks,
  type NavItem,
} from '@/lib/navigation';

const ALL_ROLES = Object.values(USER_ROLES) as UserRole[];

function expectWellFormed(items: readonly NavItem[]) {
  for (const item of items) {
    // Regression guard: an undefined entry here crashes the mobile
    // «المزيد» sheet with a white screen (shipped bug, fixed 2026-12-02).
    expect(item, 'nav item must be defined').toBeDefined();
    expect(item.id).toBeTruthy();
    expect(item.labelAr).toBeTruthy();
    expect(item.to).toBeTruthy();
    expect(item.icon, `icon for ${item.id}`).toBeDefined();
  }
}

describe('navigation config', () => {
  it('every role has well-formed desktop nav items', () => {
    for (const role of ALL_ROLES) {
      expectWellFormed(getDesktopNavItems(role));
    }
  });

  it('every role has well-formed mobile dock items', () => {
    for (const role of ALL_ROLES) {
      expectWellFormed(getMobileDockItems(role));
    }
  });

  it('every role has well-formed secondary more-links', () => {
    for (const role of ALL_ROLES) {
      expectWellFormed(getSecondaryMoreLinks(role));
    }
  });

  it('centre admin has no secondary more-links (audit is system-admin only)', () => {
    expect(getSecondaryMoreLinks(USER_ROLES.CENTER_ADMIN)).toEqual([]);
  });
});
