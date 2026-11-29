import { useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  GraduationCap,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { USER_ROLES } from '@qms/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuditLogsPage } from '@/features/audit/AuditLogsPage';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import { ChangePasswordModal } from '@/features/auth/ChangePasswordModal';
import { LoginPage } from '@/features/auth/LoginPage';
import {
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/features/auth/ProtectedRoute';
import { FacultyDashboardPage } from '@/features/dashboards/FacultyDashboardPage';
import { ProgramDashboardPage } from '@/features/dashboards/ProgramDashboardPage';
import { UniversityDashboardPage } from '@/features/dashboards/UniversityDashboardPage';
import { CenterEventsPage } from '@/features/events/CenterEventsPage';
import { EventDetailPage } from '@/features/events/EventDetailPage';
import { FacultyEventsPage } from '@/features/events/FacultyEventsPage';
import { FacultiesPage } from '@/features/hierarchy/FacultiesPage';
import { ProgramsPage } from '@/features/hierarchy/ProgramsPage';
import { NotificationBellPopover } from '@/features/notifications/NotificationBellPopover';
import { NotificationsPage } from '@/features/notifications/NotificationsPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { CenterSubmissionsPage } from '@/features/submissions/CenterSubmissionsPage';
import { FacultySubmissionsPage } from '@/features/submissions/FacultySubmissionsPage';
import { ReviewerQueuePage } from '@/features/submissions/ReviewerQueuePage';
import { SubmissionDetailPage } from '@/features/submissions/SubmissionDetailPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AppShell } from '@/layouts/AppShell';
import { useRealtimeSocket } from '@/lib/useRealtimeSocket';

function AuthenticatedShellFrame({
  pageTitleAr,
  children,
}: {
  pageTitleAr: string;
  children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const { toasts, dismissToast } = useRealtimeSocket();

  if (!user) {
    return null;
  }

  return (
    <>
      <AppShell
        pageTitleAr={pageTitleAr}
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
        {children}
      </AppShell>

      {toasts.length > 0 ? (
        <div
          aria-live="polite"
          aria-label="تنبيهات فورية"
          className="pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col gap-2 lg:inset-x-auto lg:bottom-5 lg:end-5 lg:w-[370px]"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className="pointer-events-auto flex items-start gap-2.5 rounded-[12px] border border-[#e2e8f0] border-s-4 border-s-gold bg-white p-3.5 shadow-modal"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-tint text-navy">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </div>
              <button
                type="button"
                onClick={() => {
                  dismissToast(toast.id);
                  navigate(toast.actionPath);
                }}
                className="min-w-0 flex-1 text-start"
              >
                <p className="text-sm font-bold text-navy-dark">
                  {toast.titleAr}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-[#475569]">
                  {toast.bodyAr}
                </p>
              </button>
              <button
                type="button"
                aria-label="إغلاق التنبيه"
                onClick={() => dismissToast(toast.id)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[8px] text-[#64748b] hover:bg-canvas lg:h-8 lg:w-8"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </>
  );
}

function SystemAdminHomeCard() {
  const cards = [
    {
      to: '/faculties',
      titleAr: 'إدارة الكليات',
      descriptionAr: 'إضافة وتعديل الكليات والتحكم في حالة التفعيل.',
      icon: Building2,
    },
    {
      to: '/programs',
      titleAr: 'البرامج الأكاديمية',
      descriptionAr: 'تنظيم البرامج التابعة لكل كلية ودرجاتها العلمية.',
      icon: GraduationCap,
    },
    {
      to: '/users',
      titleAr: 'المستخدمون والصلاحيات',
      descriptionAr: 'إدارة حسابات الكوادر المؤسسية وإعادة تعيين كلمات المرور.',
      icon: Users,
    },
    {
      to: '/audit-logs',
      titleAr: 'سجل التدقيق المؤسسي',
      descriptionAr: 'استعراض السجل التوثيقي غير القابل للتعديل لجميع العمليات.',
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          لوحة إدارة النظام والهيكل المؤسسي
        </h1>
        <p className="mt-1 text-sm text-[#475569]">
          مركز التحكم في الكليات والبرامج الأكاديمية وحسابات المستخدمين.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.to} to={item.to} className="block">
              <Card className="h-full transition-shadow hover:shadow-card-hover">
                <CardHeader className="pb-2">
                  <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-[12px] bg-navy-tint text-navy">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{item.titleAr}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-[#475569]">{item.descriptionAr}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function RoleHomePage() {
  const { user } = useAuth();
  if (!user) return null;

  if (user.role === USER_ROLES.REVIEWER) {
    return <Navigate to="/reviews" replace />;
  }

  if (user.role === USER_ROLES.SYSTEM_ADMIN) {
    return (
      <AuthenticatedShellFrame pageTitleAr="الرئيسية">
        <SystemAdminHomeCard />
      </AuthenticatedShellFrame>
    );
  }

  if (user.role === USER_ROLES.CENTER_ADMIN) {
    return (
      <AuthenticatedShellFrame pageTitleAr="لوحة الجامعة">
        <UniversityDashboardPage />
      </AuthenticatedShellFrame>
    );
  }

  return (
    <AuthenticatedShellFrame pageTitleAr="لوحة الكلية">
      <FacultyDashboardPage />
    </AuthenticatedShellFrame>
  );
}

function RoleEventsPage() {
  const { user } = useAuth();
  if (!user) return null;

  if (user.role === USER_ROLES.CENTER_ADMIN) {
    return (
      <AuthenticatedShellFrame pageTitleAr="أحداث الرفع">
        <CenterEventsPage />
      </AuthenticatedShellFrame>
    );
  }

  return (
    <AuthenticatedShellFrame pageTitleAr="الأحداث المطلوبة">
      <FacultyEventsPage />
    </AuthenticatedShellFrame>
  );
}

function RoleSubmissionsPage() {
  const { user } = useAuth();
  if (!user) return null;

  if (user.role === USER_ROLES.CENTER_ADMIN) {
    return (
      <AuthenticatedShellFrame pageTitleAr="إدارة التسليمات">
        <CenterSubmissionsPage />
      </AuthenticatedShellFrame>
    );
  }

  return (
    <AuthenticatedShellFrame pageTitleAr="وثائق الكلية">
      <FacultySubmissionsPage />
    </AuthenticatedShellFrame>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnlyRoute>
            <LoginPage />
          </PublicOnlyRoute>
        }
      />

      <Route
        path="/"
        element={
          <ProtectedRoute>
            <RoleHomePage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/faculties"
        element={
          <ProtectedRoute allowedRoles={[USER_ROLES.SYSTEM_ADMIN]}>
            <AuthenticatedShellFrame pageTitleAr="الكليات">
              <FacultiesPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/programs"
        element={
          <ProtectedRoute allowedRoles={[USER_ROLES.SYSTEM_ADMIN]}>
            <AuthenticatedShellFrame pageTitleAr="البرامج الأكاديمية">
              <ProgramsPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/users"
        element={
          <ProtectedRoute allowedRoles={[USER_ROLES.SYSTEM_ADMIN]}>
            <AuthenticatedShellFrame pageTitleAr="المستخدمون">
              <UsersPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/events"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <RoleEventsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/events/:id"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="تفاصيل الحدث">
              <EventDetailPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/submissions"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <RoleSubmissionsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/submissions/:id"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
              USER_ROLES.REVIEWER,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="تفاصيل التسليم والمراجعة">
              <SubmissionDetailPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/reviews"
        element={
          <ProtectedRoute allowedRoles={[USER_ROLES.REVIEWER]}>
            <AuthenticatedShellFrame pageTitleAr="المراجعات المسندة">
              <ReviewerQueuePage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/dashboards/faculties/:facultyId"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="لوحة متابعة الكلية">
              <FacultyDashboardPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/dashboards/programs/:programId"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="لوحة متابعة البرنامج">
              <ProgramDashboardPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/reports"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="التقارير والتصدير">
              <ReportsPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/audit-logs"
        element={
          <ProtectedRoute
            allowedRoles={[USER_ROLES.SYSTEM_ADMIN, USER_ROLES.CENTER_ADMIN]}
          >
            <AuthenticatedShellFrame pageTitleAr="سجل التدقيق">
              <AuditLogsPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <AuthenticatedShellFrame pageTitleAr="مركز الإشعارات">
              <NotificationsPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}

export default App;
