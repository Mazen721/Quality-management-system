import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { UserRole } from '@qms/shared';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { AppShell } from '@/layouts/AppShell';
import { getDefaultHomeRouteForRole } from '@/lib/navigation';
import { useAuth } from './useAuth';

export interface ProtectedRouteProps {
  allowedRoles?: readonly UserRole[];
  children: ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  children,
}: ProtectedRouteProps) {
  const { user, isBootstrapping } = useAuth();
  const location = useLocation();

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
    return (
      <AppShell
        pageTitleAr="صلاحيات الوصول"
        user={{
          fullNameAr: user.fullNameAr,
          role: user.role,
          jobTitleAr: user.jobTitleAr,
          facultyNameAr: user.faculty?.nameAr ?? null,
        }}
      >
        <EmptyStateCard
          icon={ShieldAlert}
          titleAr="غير مصرح لك بالوصول إلى هذه الصفحة"
          descriptionAr="لا يمتلك دورك الوظيفي الحالي صلاحية استعراض هذا القسم من المنصة."
        />
      </AppShell>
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
