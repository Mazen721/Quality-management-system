import {
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileBarChart2,
  FolderCheck,
  GraduationCap,
  Home,
  MoreHorizontal,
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

const SYSTEM_ADMIN_NAV: readonly NavItem[] = [
  {
    id: 'home',
    labelAr: 'الرئيسية',
    mobileDockLabelAr: 'الرئيسية',
    to: '/',
    icon: Home,
  },
  {
    id: 'faculties',
    labelAr: 'الكليات',
    mobileDockLabelAr: 'الكليات',
    to: '/faculties',
    icon: Building2,
  },
  {
    id: 'programs',
    labelAr: 'البرامج الأكاديمية',
    mobileDockLabelAr: 'البرامج',
    to: '/programs',
    icon: GraduationCap,
  },
  {
    id: 'users',
    labelAr: 'المستخدمون',
    mobileDockLabelAr: 'المستخدمون',
    to: '/users',
    icon: Users,
  },
  {
    id: 'audit',
    labelAr: 'سجل التدقيق',
    mobileDockLabelAr: 'التدقيق',
    to: '/audit-logs',
    icon: ShieldCheck,
  },
];

const CENTER_ADMIN_DESKTOP_NAV: readonly NavItem[] = [
  {
    id: 'home',
    labelAr: 'لوحة الجامعة',
    mobileDockLabelAr: 'الرئيسية',
    to: '/',
    icon: Home,
  },
  {
    id: 'events',
    labelAr: 'أحداث الرفع',
    mobileDockLabelAr: 'الأحداث',
    to: '/events',
    icon: CalendarClock,
  },
  {
    id: 'submissions',
    labelAr: 'التسليمات',
    mobileDockLabelAr: 'التسليمات',
    to: '/submissions',
    icon: FolderCheck,
  },
  {
    id: 'reports',
    labelAr: 'التقارير',
    mobileDockLabelAr: 'التقارير',
    to: '/reports',
    icon: FileBarChart2,
  },
];

const CENTER_ADMIN_MOBILE_DOCK: readonly NavItem[] = [
  CENTER_ADMIN_DESKTOP_NAV[0],
  CENTER_ADMIN_DESKTOP_NAV[1],
  CENTER_ADMIN_DESKTOP_NAV[2],
  CENTER_ADMIN_DESKTOP_NAV[3],
  {
    id: 'more',
    labelAr: 'المزيد',
    mobileDockLabelAr: 'المزيد',
    to: '#more',
    icon: MoreHorizontal,
    opensMoreSheet: true,
  },
];

const FACULTY_DIRECTOR_NAV: readonly NavItem[] = [
  {
    id: 'home',
    labelAr: 'لوحة الكلية',
    mobileDockLabelAr: 'الرئيسية',
    to: '/',
    icon: Home,
  },
  {
    id: 'events',
    labelAr: 'الأحداث المطلوبة',
    mobileDockLabelAr: 'الأحداث',
    to: '/events',
    icon: CalendarClock,
  },
  {
    id: 'submissions',
    labelAr: 'وثائق الكلية',
    mobileDockLabelAr: 'التسليمات',
    to: '/submissions',
    icon: FolderCheck,
  },
  {
    id: 'reports',
    labelAr: 'التقارير',
    mobileDockLabelAr: 'التقارير',
    to: '/reports',
    icon: FileBarChart2,
  },
];

const FACULTY_DIRECTOR_MOBILE_DOCK: readonly NavItem[] = [
  ...FACULTY_DIRECTOR_NAV,
  {
    id: 'account',
    labelAr: 'حسابي',
    mobileDockLabelAr: 'حسابي',
    to: '#more',
    icon: User,
    opensMoreSheet: true,
  },
];

const REVIEWER_NAV: readonly NavItem[] = [
  {
    id: 'reviews',
    labelAr: 'المراجعات المسندة',
    mobileDockLabelAr: 'المراجعات',
    to: '/reviews',
    icon: ClipboardCheck,
  },
];

const REVIEWER_MOBILE_DOCK: readonly NavItem[] = [
  ...REVIEWER_NAV,
  {
    id: 'account',
    labelAr: 'حسابي',
    mobileDockLabelAr: 'حسابي',
    to: '#more',
    icon: User,
    opensMoreSheet: true,
  },
];

export function getDesktopNavItems(role: UserRole): readonly NavItem[] {
  switch (role) {
    case USER_ROLES.SYSTEM_ADMIN:
      return SYSTEM_ADMIN_NAV;
    case USER_ROLES.CENTER_ADMIN:
      return CENTER_ADMIN_DESKTOP_NAV;
    case USER_ROLES.FACULTY_UNIT_DIRECTOR:
      return FACULTY_DIRECTOR_NAV;
    case USER_ROLES.REVIEWER:
      return REVIEWER_NAV;
  }
}

export function getMobileDockItems(role: UserRole): readonly NavItem[] {
  switch (role) {
    case USER_ROLES.SYSTEM_ADMIN:
      return SYSTEM_ADMIN_NAV;
    case USER_ROLES.CENTER_ADMIN:
      return CENTER_ADMIN_MOBILE_DOCK;
    case USER_ROLES.FACULTY_UNIT_DIRECTOR:
      return FACULTY_DIRECTOR_MOBILE_DOCK;
    case USER_ROLES.REVIEWER:
      return REVIEWER_MOBILE_DOCK;
  }
}

export function getDefaultHomeRouteForRole(role: UserRole): string {
  if (role === USER_ROLES.REVIEWER) {
    return '/reviews';
  }
  return '/';
}

export function getSecondaryMoreLinks(role: UserRole): readonly NavItem[] {
  // The centre admin's secondary link used to be the audit log (desktop nav
  // index 4). The audit trail is SYSTEM_ADMIN-only since 2026-12-01, so that
  // item no longer exists and no role currently has secondary more-links;
  // the sheet still carries the account actions (password change, logout).
  void role;
  return [];
}
