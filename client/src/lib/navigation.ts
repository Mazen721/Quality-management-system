import {
  Bell,
  Building2,
  GraduationCap,
  Home,
  ShieldCheck,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { USER_ROLES, type UserRole } from '@qms/shared';

export interface NavItem {
  id: string;
  labelAr: string;
  mobileDockLabelAr: string;
  to: string;
  icon: LucideIcon;
  opensMoreSheet?: boolean;
}

/**
 * 002-simplify-checklist: one path only — faculty → item → upload/view.
 * Centre/reviewer see the faculties list; a faculty manager lands directly
 * on their own faculty file. System Admin keeps the setup screens.
 */

const SYSTEM_ADMIN_NAV: readonly NavItem[] = [
  { id: 'home', labelAr: 'الرئيسية', mobileDockLabelAr: 'الرئيسية', to: '/', icon: Home },
  { id: 'faculties', labelAr: 'الكليات', mobileDockLabelAr: 'الكليات', to: '/faculties', icon: Building2 },
  { id: 'programs', labelAr: 'البرامج الأكاديمية', mobileDockLabelAr: 'البرامج', to: '/programs', icon: GraduationCap },
  { id: 'users', labelAr: 'المستخدمون', mobileDockLabelAr: 'المستخدمون', to: '/users', icon: Users },
  { id: 'audit', labelAr: 'سجل التدقيق', mobileDockLabelAr: 'التدقيق', to: '/audit-logs', icon: ShieldCheck },
];

const FACULTIES_NAV: readonly NavItem[] = [
  { id: 'faculties', labelAr: 'الكليات', mobileDockLabelAr: 'الكليات', to: '/', icon: Building2 },
  { id: 'notifications', labelAr: 'الإشعارات', mobileDockLabelAr: 'الإشعارات', to: '/notifications', icon: Bell },
];

const MY_FACULTY_NAV: readonly NavItem[] = [
  { id: 'my-faculty', labelAr: 'ملف كليتي', mobileDockLabelAr: 'كليتي', to: '/', icon: Building2 },
  { id: 'notifications', labelAr: 'الإشعارات', mobileDockLabelAr: 'الإشعارات', to: '/notifications', icon: Bell },
];

const ACCOUNT_DOCK_ITEM: NavItem = {
  id: 'account',
  labelAr: 'حسابي',
  mobileDockLabelAr: 'حسابي',
  to: '#more',
  icon: User,
  opensMoreSheet: true,
};

export function getDesktopNavItems(role: UserRole): readonly NavItem[] {
  switch (role) {
    case USER_ROLES.SYSTEM_ADMIN:
      return SYSTEM_ADMIN_NAV;
    case USER_ROLES.CENTER_ADMIN:
    case USER_ROLES.REVIEWER:
      return FACULTIES_NAV;
    case USER_ROLES.FACULTY_UNIT_DIRECTOR:
      return MY_FACULTY_NAV;
  }
}

export function getMobileDockItems(role: UserRole): readonly NavItem[] {
  switch (role) {
    case USER_ROLES.SYSTEM_ADMIN:
      return SYSTEM_ADMIN_NAV;
    case USER_ROLES.CENTER_ADMIN:
    case USER_ROLES.REVIEWER:
      return [...FACULTIES_NAV, ACCOUNT_DOCK_ITEM];
    case USER_ROLES.FACULTY_UNIT_DIRECTOR:
      return [...MY_FACULTY_NAV, ACCOUNT_DOCK_ITEM];
  }
}

export function getDefaultHomeRouteForRole(role: UserRole): string {
  // Every role lands on `/`: centre/reviewer get the faculties list, the
  // faculty manager gets their own faculty file, system admin gets setup.
  void role;
  return '/';
}

export function getSecondaryMoreLinks(role: UserRole): readonly NavItem[] {
  // No secondary links; the sheet carries account actions only.
  void role;
  return [];
}
