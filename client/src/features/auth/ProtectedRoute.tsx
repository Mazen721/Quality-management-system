import { useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { UserRole } from '@qms/shared';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { NotificationBellPopover } from '@/features/notifications/NotificationBellPopover';
import { NotificationBellProvider } from '@/features/notifications/NotificationBellProvider';
import { AppShell } from '@/layouts/AppShell';
import { getDefaultHomeRouteForRole } from '@/lib/navigation';
import { ChangePasswordModal } from './ChangePasswordModal';
import { useAuth } from './useAuth';

export interface ProtectedRouteProps {
  allowedRoles?: readonly UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const { user, isBootstrapping, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  if (isBootstrapping) {
    return (
      <div className="min-h-[100dvh] bg-canvas p-4 lg:p-8">
        <div className="mx-auto max-w-[1360px]">
          <LoadingSkeleton count={3} />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    // The denied screen must never be a dead end: it gets the same shell
    // wiring as regular pages (working account menu with logout and change
    // password, live notification bell) plus an explicit escape action to
    // the current role's home. Without this, browser Back after switching
    // accounts lands here with no way to log out or go anywhere labelled.
    return (
      <>
        <NotificationBellProvider>
          <AppShell
            pageTitleAr="صلاحيات الوصول"
            user={{
              fullNameAr: user.fullNameAr,
              role: user.role,
              jobTitleAr: user.jobTitleAr,
              facultyNameAr: user.faculty?.nameAr ?? null,
            }}
            renderNotificationTrigger={(compact) => (
              <NotificationBellPopover compact={compact} />
            )}
            onOpenNotifications={() => navigate('/notifications')}
            onChangePassword={() => setChangePasswordOpen(true)}
            onLogout={() => {
              void logout().then(() => navigate('/login', { replace: true }));
            }}
          >
            <EmptyStateCard
              icon={ShieldAlert}
              titleAr="غير مصرح لك بالوصول إلى هذه الصفحة"
              descriptionAr="لا يمتلك دورك الوظيفي الحالي صلاحية استعراض هذا القسم من المنصة."
              actionLabelAr="العودة إلى صفحتي الرئيسية"
              onAction={() =>
                navigate(getDefaultHomeRouteForRole(user.role), { replace: true })
              }
            />
          </AppShell>
        </NotificationBellProvider>

        <ChangePasswordModal
          open={changePasswordOpen}
          onClose={() => setChangePasswordOpen(false)}
        />
      </>
    );
  }

  return <>{children}</>;
}

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { user, isBootstrapping } = useAuth();

  if (isBootstrapping) {
    return (
      <div className="min-h-[100dvh] bg-canvas p-4 lg:p-8">
        <div className="mx-auto max-w-md">
          <LoadingSkeleton count={1} />
        </div>
      </div>
    );
  }

  if (user) {
    return <Navigate to={getDefaultHomeRouteForRole(user.role)} replace />;
  }

  return <>{children}</>;
}
