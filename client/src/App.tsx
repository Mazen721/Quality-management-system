import { useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Building2,
  CheckCircle2,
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
import { apiRequest } from '@/lib/api-client';
import { useRealtimeSocket } from '@/lib/useRealtimeSocket';
import { formatArabicDateTime } from '@/features/events/event-formatters';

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

interface AdminOverviewUser {
  role: string;
  isActive: boolean;
}

interface AdminOverviewAuditEntry {
  id: string;
  summaryAr: string;
  createdAt: string;
}

function SystemAdminHomeCard() {
  const overviewQuery = useQuery({
    queryKey: ['admin-home-overview'],
    queryFn: async () => {
      const [facultiesRes, programsRes, usersRes, auditRes] =
        await Promise.all([
          apiRequest<unknown[]>('/faculties?limit=100'),
          apiRequest<unknown[]>('/programs?limit=100'),
          apiRequest<AdminOverviewUser[]>('/users?page=1&limit=100'),
          apiRequest<AdminOverviewAuditEntry[]>('/audit-logs?page=1&limit=5'),
        ]);
      return {
        facultiesCount: facultiesRes.data.length,
        programsCount: programsRes.data.length,
        users: usersRes.data,
        recentActivity: auditRes.data,
      };
    },
  });

  const overview = overviewQuery.data;
  const users = overview?.users ?? [];
  const reviewersCount = users.filter((u) => u.role === 'REVIEWER').length;
  const activeReviewersCount = users.filter(
    (u) => u.role === 'REVIEWER' && u.isActive,
  ).length;
  const inactiveCount = users.filter((u) => !u.isActive).length;

  const cards = [
    {
      to: '/faculties',
      titleAr: 'إدارة الكليات',
      descriptionAr: overview
        ? `مسجّل دلوقتي ${overview.facultiesCount} كلية — إضافة وتعديل الكليات والتحكم في حالة التفعيل.`
        : 'إضافة وتعديل الكليات والتحكم في حالة التفعيل.',
      icon: Building2,
    },
    {
      to: '/programs',
      titleAr: 'البرامج الأكاديمية',
      descriptionAr: overview
        ? `مسجّل دلوقتي ${overview.programsCount} برنامج — تنظيم البرامج التابعة لكل كلية ودرجاتها العلمية.`
        : 'تنظيم البرامج التابعة لكل كلية ودرجاتها العلمية.',
      icon: GraduationCap,
    },
    {
      to: '/users',
      titleAr: 'المستخدمون والصلاحيات',
      descriptionAr: overview
        ? `مسجّل دلوقتي ${users.length} حساب (${reviewersCount} مراجع) — إدارة الحسابات وإعادة تعيين كلمات المرور.`
        : 'إدارة حسابات الكوادر المؤسسية وإعادة تعيين كلمات المرور.',
      icon: Users,
    },
    {
      to: '/audit-logs',
      titleAr: 'سجل التدقيق المؤسسي',
      descriptionAr:
        'السجل التوثيقي غير القابل للتعديل لجميع العمليات — يظهر لك انت بس.',
      icon: ShieldCheck,
    },
  ];

  const setupChecks = overview
    ? [
        {
          ok: overview.facultiesCount > 0,
          labelAr: `الكليات مضافة (${overview.facultiesCount} كلية)`,
        },
        {
          ok: overview.programsCount > 0,
          labelAr: `البرامج الأكاديمية مضافة (${overview.programsCount} برنامج)`,
        },
        {
          ok: activeReviewersCount > 0,
          labelAr: `يوجد مراجعون نشطون جاهزون للتوجيه (${activeReviewersCount} مراجع)`,
        },
        {
          ok: inactiveCount === 0,
          labelAr:
            inactiveCount === 0
              ? 'لا توجد حسابات موقوفة'
              : `يوجد ${inactiveCount} حساب موقوف — راجع صفحة المستخدمين`,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          لوحة إدارة النظام والهيكل المؤسسي
        </h1>
        <p className="mt-1 text-sm text-[#475569]">
          شغلُك هنا الإعداد بس: الكليات والبرامج والحسابات — شغل الجودة نفسه
          بيتم من حسابات المركز والكليات والمراجعين.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            labelAr: 'كلية مسجلة',
            value: overview?.facultiesCount ?? '—',
          },
          {
            labelAr: 'برنامج أكاديمي',
            value: overview?.programsCount ?? '—',
          },
          {
            labelAr: 'حساب مستخدم',
            value: overview ? users.length : '—',
          },
          {
            labelAr: 'مراجع نشط',
            value: overview ? activeReviewersCount : '—',
          },
        ].map((stat) => (
          <div key={stat.labelAr} className="qms-card p-4 text-center">
            <p className="tabular-nums text-3xl font-extrabold text-navy">
              {stat.value}
            </p>
            <p className="mt-1 text-xs font-bold text-[#475569]">
              {stat.labelAr}
            </p>
          </div>
        ))}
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

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="qms-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
            <Activity className="h-5 w-5 text-navy" aria-hidden="true" />
            <h2 className="text-base font-bold text-navy-dark">
              أحدث نشاط في النظام
            </h2>
          </div>
          {overview && overview.recentActivity.length > 0 ? (
            <>
              <div className="divide-y divide-[#e2e8f0]">
                {overview.recentActivity.map((entry) => (
                  <div key={entry.id} className="px-4 py-3 lg:px-5">
                    <p className="text-sm text-navy-dark">{entry.summaryAr}</p>
                    <p className="tabular-nums mt-0.5 text-xs text-[#64748b]">
                      {formatArabicDateTime(entry.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="border-t border-[#e2e8f0] px-4 py-3 lg:px-5">
                <Link
                  to="/audit-logs"
                  className="text-sm font-bold text-navy hover:underline"
                >
                  فتح سجل التدقيق الكامل
                </Link>
              </div>
            </>
          ) : (
            <p className="p-6 text-center text-sm text-[#475569]">
              لا يوجد نشاط مسجل بعد.
            </p>
          )}
        </section>

        <section className="qms-card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#e2e8f0] px-4 py-3.5 lg:px-5">
            <CheckCircle2 className="h-5 w-5 text-navy" aria-hidden="true" />
            <h2 className="text-base font-bold text-navy-dark">حالة الإعداد</h2>
          </div>
          <div className="space-y-3 px-4 py-4 lg:px-5">
            {setupChecks.map((check) => (
              <p
                key={check.labelAr}
                className="flex items-start gap-2 text-sm text-navy-dark"
              >
                <CheckCircle2
                  className={
                    check.ok
                      ? 'mt-0.5 h-4 w-4 shrink-0 text-[#15803d]'
                      : 'mt-0.5 h-4 w-4 shrink-0 text-[#b45309]'
                  }
                  aria-hidden="true"
                />
                <span>{check.labelAr}</span>
              </p>
            ))}
            <p className="border-t border-[#f1f5f9] pt-3 text-xs text-[#64748b]">
              لو أي بند ناقص، كمّله من الكروت اللي فوق قبل ما المركز يبدأ ينشر
              أحداث الرفع.
            </p>
          </div>
        </section>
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
          <ProtectedRoute allowedRoles={[USER_ROLES.SYSTEM_ADMIN]}>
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
