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

  it('002 simplification: centre/faculty/reviewer nav has no events, submissions, reports or dashboards', () => {
    const forbidden = ['/events', '/submissions', '/reports', '/reviews'];
    for (const role of [
      USER_ROLES.CENTER_ADMIN,
      USER_ROLES.FACULTY_UNIT_DIRECTOR,
      USER_ROLES.REVIEWER,
    ]) {
      const items = [
        ...getDesktopNavItems(role),
        ...getMobileDockItems(role),
      ];
      for (const item of items) {
        expect(forbidden).not.toContain(item.to);
        expect(item.to.startsWith('/dashboards')).toBe(false);
      }
    }
  });

  it('002 simplification: centre and reviewer start at faculties, faculty at own file, both via /', () => {
    expect(getDesktopNavItems(USER_ROLES.CENTER_ADMIN)[0].labelAr).toBe('الكليات');
    expect(getDesktopNavItems(USER_ROLES.REVIEWER)[0].labelAr).toBe('الكليات');
    expect(
      getDesktopNavItems(USER_ROLES.FACULTY_UNIT_DIRECTOR)[0].labelAr,
    ).toBe('ملف كليتي');
    expect(
      getMobileDockItems(USER_ROLES.CENTER_ADMIN).map((i) => i.mobileDockLabelAr),
    ).toEqual(['الكليات', 'التدريب', 'حسابي']);
  });

  it('003 training: exactly two top items beside faculties, none for system admin', () => {
    expect(
      getDesktopNavItems(USER_ROLES.CENTER_ADMIN).map((i) => i.labelAr),
    ).toEqual(['الكليات', 'التدريب']);
    expect(
      getDesktopNavItems(USER_ROLES.REVIEWER).map((i) => i.labelAr),
    ).toEqual(['الكليات', 'التدريب']);
    expect(
      getDesktopNavItems(USER_ROLES.FACULTY_UNIT_DIRECTOR).map(
        (i) => i.labelAr,
      ),
    ).toEqual(['ملف كليتي', 'التدريب']);
    expect(
      getDesktopNavItems(USER_ROLES.SYSTEM_ADMIN).map((i) => i.to),
    ).not.toContain('/training');
  });

  it('system admin keeps setup nav including audit', () => {
    expect(
      getDesktopNavItems(USER_ROLES.SYSTEM_ADMIN).map((i) => i.to),
    ).toEqual(['/', '/faculties', '/programs', '/users', '/audit-logs']);
  });
});
