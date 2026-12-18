import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, KeyRound, LogOut, User, X } from 'lucide-react';
import { USER_ROLE_LABELS_AR, type UserJobTitleAr, type UserRole } from '@qms/shared';
import { BrandLogoSlot } from '@/components/shared/BrandLogoSlot';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import {
  getDesktopNavItems,
  getMobileDockItems,
  getSecondaryMoreLinks,
  type NavItem,
} from '@/lib/navigation';

export interface ShellUserSummary {
  fullNameAr: string;
  role: UserRole;
  jobTitleAr: UserJobTitleAr | string;
  facultyNameAr?: string | null;
}

export interface AppShellProps {
  pageTitleAr: string;
  user?: ShellUserSummary | null;
  unreadNotificationsCount?: number;
  renderNotificationTrigger?: (compact: boolean) => ReactNode;
  onOpenNotifications?: () => void;
  onChangePassword?: () => void;
  onLogout?: () => void;
  children: ReactNode;
}

function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.opensMoreSheet) return false;
  if (item.to === '/') return pathname === '/';
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function NotificationTrigger({
  unreadCount,
  onClick,
  compact = false,
}: {
  unreadCount: number;
  onClick?: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="الإشعارات"
      className={cn(
        'relative inline-flex items-center justify-center rounded-[10px] text-white transition-colors hover:bg-navy-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
        compact ? 'h-11 w-11' : 'h-10 w-10',
      )}
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {unreadCount > 0 ? (
        <span
          className={cn(
            'tabular-nums absolute inline-flex items-center justify-center rounded-full bg-gold font-bold text-navy-dark',
            compact
              ? 'top-1.5 end-1.5 min-w-4 px-1 text-[0.625rem] leading-4'
              : '-top-0.5 -end-0.5 min-w-5 px-1.5 py-0.5 text-[0.6875rem] leading-none',
          )}
        >
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      ) : null}
    </button>
  );
}

function DesktopTopBar({
  pathname,
  navItems,
  user,
  unreadCount,
  renderNotificationTrigger,
  onOpenNotifications,
  onOpenMoreSheet,
}: {
  pathname: string;
  navItems: readonly NavItem[];
  user?: ShellUserSummary | null;
  unreadCount: number;
  renderNotificationTrigger?: (compact: boolean) => ReactNode;
  onOpenNotifications?: () => void;
  onOpenMoreSheet: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 hidden h-16 border-b-2 border-gold/35 bg-navy shadow-topbar lg:block">
      <div className="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-4 px-6">
        <Link to="/" className="flex items-center gap-3">
          <BrandLogoSlot size="desktop" />
          <span aria-hidden="true" className="h-6 w-px bg-white/15" />
          <span className="whitespace-nowrap text-[1.0625rem] font-bold text-white">
            نظام إدارة الجودة
          </span>
        </Link>

        {navItems.length > 0 ? (
          <nav aria-label="التنقل الرئيسي" className="flex items-center gap-1.5">
            {navItems.map((item) => {
              const active = isNavItemActive(item, pathname);
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  className={cn(
                    'whitespace-nowrap rounded-lg px-3.5 py-2 text-[0.9375rem] font-semibold transition-colors',
                    active
                      ? 'border-b-[3px] border-gold bg-navy-dark text-gold-light'
                      : 'text-white/85 hover:bg-navy-light hover:text-white',
                  )}
                >
                  {item.labelAr}
                </Link>
              );
            })}
          </nav>
        ) : null}

        <div className="flex items-center gap-2.5">
          {user ? (
            <>
              {renderNotificationTrigger ? (
                renderNotificationTrigger(false)
              ) : (
                <NotificationTrigger
                  unreadCount={unreadCount}
                  onClick={onOpenNotifications}
                />
              )}
              <button
                type="button"
                onClick={onOpenMoreSheet}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-navy-light px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-navy-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                <User className="h-4 w-4 text-gold-light" aria-hidden="true" />
                <span className="max-w-[160px] truncate">{user.fullNameAr}</span>
                <span className="text-gold-light">•</span>
                <span className="text-white/90">
                  {user.jobTitleAr || USER_ROLE_LABELS_AR[user.role]}
                </span>
              </button>
            </>
          ) : (
            <span className="rounded-full bg-navy-light px-3.5 py-1.5 text-xs font-semibold text-gold-light">
              جامعة المنصورة الأهلية
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

function MobileTopHeader({
  pageTitleAr,
  hasUser,
  unreadCount,
  renderNotificationTrigger,
  onOpenNotifications,
  onOpenMoreSheet,
}: {
  pageTitleAr: string;
  hasUser: boolean;
  unreadCount: number;
  renderNotificationTrigger?: (compact: boolean) => ReactNode;
  onOpenNotifications?: () => void;
  onOpenMoreSheet: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-2 border-b border-gold/30 bg-navy px-3 shadow-topbar lg:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <BrandLogoSlot size="mobile" />
        <h1 className="truncate text-base font-bold text-white">{pageTitleAr}</h1>
      </div>

      {hasUser ? (
        <div className="flex shrink-0 items-center gap-1">
          {renderNotificationTrigger ? (
            renderNotificationTrigger(true)
          ) : (
            <NotificationTrigger
              unreadCount={unreadCount}
              onClick={onOpenNotifications}
              compact
            />
          )}
          <button
            type="button"
            onClick={onOpenMoreSheet}
            aria-label="حسابي"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-white hover:bg-navy-light"
          >
            <User className="h-5 w-5 text-gold-light" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </header>
  );
}

function MobileBottomDock({
  pathname,
  dockItems,
  onOpenMoreSheet,
}: {
  pathname: string;
  dockItems: readonly NavItem[];
  onOpenMoreSheet: () => void;
}) {
  if (dockItems.length === 0) return null;

  return (
    <nav
      aria-label="التنقل السفلي"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-navy-light bg-navy-dark shadow-dock lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div
        className="grid h-16 items-center px-1.5"
        style={{
          gridTemplateColumns: `repeat(${dockItems.length}, minmax(0, 1fr))`,
        }}
      >
        {dockItems.map((item) => {
          const Icon = item.icon;
          const active = isNavItemActive(item, pathname);

          if (item.opensMoreSheet) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={onOpenMoreSheet}
                className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1.5 text-white/75 transition-colors hover:text-white"
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap text-[0.6875rem] font-semibold leading-tight">
                  {item.mobileDockLabelAr}
                </span>
              </button>
            );
          }

          return (
            <Link
              key={item.id}
              to={item.to}
              className="flex min-h-[44px] items-center justify-center px-0.5"
            >
              <span
                className={cn(
                  'inline-flex flex-col items-center justify-center gap-0.5 rounded-full px-2.5 py-1.5 transition-colors',
                  active
                    ? 'bg-gold font-bold text-navy-dark'
                    : 'text-white/75 hover:text-white',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap text-[0.6875rem] leading-tight">
                  {item.mobileDockLabelAr}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

function AccountMoreSheet({
  user,
  secondaryLinks,
  onClose,
  onChangePassword,
  onLogout,
}: {
  user: ShellUserSummary;
  secondaryLinks: readonly NavItem[];
  onClose: () => void;
  onChangePassword?: () => void;
  onLogout?: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="خيارات الحساب والتنقل"
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-dark/55 backdrop-blur-[2px] md:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[480px] rounded-t-[18px] bg-white p-5 shadow-modal md:rounded-[18px]"
        style={{ paddingBottom: 'calc(20px + env(safe-area-inset-bottom, 0px))' }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f0] pb-4">
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-navy-dark">
              {user.fullNameAr}
            </p>
            <p className="mt-0.5 text-sm text-[#475569]">
              {user.jobTitleAr || USER_ROLE_LABELS_AR[user.role]}
              {user.facultyNameAr ? ` — ${user.facultyNameAr}` : ''}
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] text-[#475569] hover:bg-canvas"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          {secondaryLinks.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.id}
                to={link.to}
                onClick={onClose}
                className="flex min-h-[44px] items-center gap-3 rounded-[10px] border border-[#e2e8f0] px-4 py-2.5 text-sm font-semibold text-navy hover:bg-navy-tint"
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{link.labelAr}</span>
              </Link>
            );
          })}

          {onChangePassword ? (
            <Button
              type="button"
              variant="secondary"
              className="justify-start"
              onClick={() => {
                onClose();
                onChangePassword();
              }}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>تغيير كلمة المرور</span>
            </Button>
          ) : null}

          {onLogout ? (
            <Button
              type="button"
              variant="danger"
              className="justify-start"
              onClick={() => {
                onClose();
                onLogout();
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function AppShell({
  pageTitleAr,
  user,
  unreadNotificationsCount = 0,
  renderNotificationTrigger,
  onOpenNotifications,
  onChangePassword,
  onLogout,
  children,
}: AppShellProps) {
  const { pathname } = useLocation();
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);

  const desktopNavItems = user ? getDesktopNavItems(user.role) : [];
  const mobileDockItems = user ? getMobileDockItems(user.role) : [];
  const secondaryLinks = user ? getSecondaryMoreLinks(user.role) : [];

  return (
    <div className="min-h-[100dvh] bg-canvas text-navy-dark">
      <DesktopTopBar
        pathname={pathname}
        navItems={desktopNavItems}
        user={user}
        unreadCount={unreadNotificationsCount}
        renderNotificationTrigger={renderNotificationTrigger}
        onOpenNotifications={onOpenNotifications}
        onOpenMoreSheet={() => setMoreSheetOpen(true)}
      />

      <MobileTopHeader
        pageTitleAr={pageTitleAr}
        hasUser={Boolean(user)}
        unreadCount={unreadNotificationsCount}
        renderNotificationTrigger={renderNotificationTrigger}
        onOpenNotifications={onOpenNotifications}
        onOpenMoreSheet={() => setMoreSheetOpen(true)}
      />

      <main
        className={cn(
          'mx-auto w-full max-w-[1360px] px-3 py-4 sm:px-4 lg:px-6 lg:py-6',
          mobileDockItems.length > 0
            ? 'pb-[calc(84px+env(safe-area-inset-bottom,0px))] lg:pb-8'
            : 'pb-8',
        )}
      >
        {children}
      </main>

      <MobileBottomDock
        pathname={pathname}
        dockItems={mobileDockItems}
        onOpenMoreSheet={() => setMoreSheetOpen(true)}
      />

      {moreSheetOpen && user ? (
        <AccountMoreSheet
          user={user}
          secondaryLinks={secondaryLinks}
          onClose={() => setMoreSheetOpen(false)}
          onChangePassword={onChangePassword}
          onLogout={onLogout}
        />
      ) : null}
    </div>
  );
}
