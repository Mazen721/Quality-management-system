import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Building2,
  CheckCircle2,
  GraduationCap,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { USER_ROLES } from '@qms/shared';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import { ChangePasswordModal } from '@/features/auth/ChangePasswordModal';
import {
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/features/auth/ProtectedRoute';
import { NotificationBellPopover } from '@/features/notifications/NotificationBellPopover';
import { NotificationBellProvider } from '@/features/notifications/NotificationBellProvider';
import { AppShell } from '@/layouts/AppShell';
import { apiRequest } from '@/lib/api-client';
import { formatArabicDateTime } from '@/features/events/event-formatters';

const AuditLogsPage = lazy(() =>
  import('@/features/audit/AuditLogsPage').then((module) => ({
    default: module.AuditLogsPage,
  })),
);
const LoginPage = lazy(() =>
  import('@/features/auth/LoginPage').then((module) => ({
    default: module.LoginPage,
  })),
);
const FacultiesHomePage = lazy(() =>
  import('@/features/checklist/FacultiesHomePage').then((module) => ({
    default: module.FacultiesHomePage,
  })),
);
const FacultyChecklistPage = lazy(() =>
  import('@/features/checklist/FacultyChecklistPage').then((module) => ({
    default: module.FacultyChecklistPage,
  })),
);
const TrainingCourseFormPage = lazy(() =>
  import('@/features/training/TrainingCourseFormPage').then((module) => ({
    default: module.TrainingCourseFormPage,
  })),
);
const TrainingCoursePage = lazy(() =>
  import('@/features/training/TrainingCoursePage').then((module) => ({
    default: module.TrainingCoursePage,
  })),
);
const TrainingListPage = lazy(() =>
  import('@/features/training/TrainingListPage').then((module) => ({
    default: module.TrainingListPage,
  })),
);
const FacultiesPage = lazy(() =>
  import('@/features/hierarchy/FacultiesPage').then((module) => ({
    default: module.FacultiesPage,
  })),
);
const ProgramsPage = lazy(() =>
  import('@/features/hierarchy/ProgramsPage').then((module) => ({
    default: module.ProgramsPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('@/features/notifications/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
);
const UsersPage = lazy(() =>
  import('@/features/users/UsersPage').then((module) => ({
    default: module.UsersPage,
  })),
);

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

  if (!user) {
    return null;
  }

  return (
    <>
      <NotificationBellProvider>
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
      </NotificationBellProvider>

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
      const facultiesCount =
        facultiesRes.meta?.total ?? facultiesRes.data.length;
      const programsCount = programsRes.meta?.total ?? programsRes.data.length;
      const usersCount = usersRes.meta?.total ?? usersRes.data.length;
      return {
        facultiesCount,
        programsCount,
        usersCount,
        users: usersRes.data,
        recentActivity: auditRes.data,
      };
    },
    refetchOnWindowFocus: false,
  });

  const overview = overviewQuery.data;
  const overviewLoading = overviewQuery.isPending;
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
        ? `مسجّل دلوقتي ${overview.usersCount ?? users.length} حساب (${reviewersCount} مراجع) — إدارة الحسابات وإعادة تعيين كلمات المرور.`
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
          labelAr: `حسابات المراجعين النشطة (${activeReviewersCount} مراجع) — عرض فقط`,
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
          بيتم من حسابات المركز ومديري وحدات الجودة بالكليات.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            labelAr: 'كلية مسجلة',
            value: overviewLoading ? null : (overview?.facultiesCount ?? '—'),
          },
          {
            labelAr: 'برنامج أكاديمي',
            value: overviewLoading ? null : (overview?.programsCount ?? '—'),
          },
          {
            labelAr: 'حساب مستخدم',
            value: overviewLoading
              ? null
              : overview
                ? (overview.usersCount ?? users.length)
                : '—',
          },
          {
            labelAr: 'مراجع (عرض فقط)',
            value: overviewLoading ? null : (overview ? activeReviewersCount : '—'),
          },
        ].map((stat) => (
          <div key={stat.labelAr} className="qms-card p-4 text-center">
            {stat.value === null ? (
              <div
                role="status"
                aria-label={`جاري تحميل ${stat.labelAr}`}
                className="mx-auto my-1.5 h-8 w-14 animate-pulse rounded bg-[#e2e8f0]"
              />
            ) : (
              <p className="tabular-nums text-3xl font-extrabold text-navy">
                {stat.value}
              </p>
            )}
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
          {overviewLoading ? (
            <div
              role="status"
              aria-label="جاري تحميل أحدث نشاط في النظام"
              className="space-y-3 p-4 lg:p-5"
            >
              {[0, 1, 2].map((item) => (
                <div key={item} className="space-y-2">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-[#e2e8f0]" />
                  <div className="h-3 w-1/4 animate-pulse rounded bg-[#f1f5f9]" />
                </div>
              ))}
            </div>
          ) : overview && overview.recentActivity.length > 0 ? (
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
            {overviewLoading ? (
              <div
                role="status"
                aria-label="جاري تحميل حالة الإعداد"
                className="space-y-3"
              >
                {[0, 1, 2, 3].map((item) => (
                  <div
                    key={item}
                    className="h-4 w-4/5 animate-pulse rounded bg-[#e2e8f0]"
                  />
                ))}
              </div>
            ) : (
              setupChecks.map((check) => (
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
              ))
            )}
            <p className="border-t border-[#f1f5f9] pt-3 text-xs text-[#64748b]">
              لو أي بند ناقص، كمّله من الكروت اللي فوق عشان ملفات الكليات
              تظهر كاملة عند المركز.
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

  if (user.role === USER_ROLES.SYSTEM_ADMIN) {
    return (
      <AuthenticatedShellFrame pageTitleAr="الرئيسية">
        <SystemAdminHomeCard />
      </AuthenticatedShellFrame>
    );
  }

  if (user.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    return (
      <AuthenticatedShellFrame pageTitleAr="ملف كليتي">
        {user.facultyId ? (
          <FacultyChecklistPage facultyId={user.facultyId} showBackLink={false} />
        ) : (
          <p className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center font-bold text-[#be123c]">
            حسابك مش مربوط بكلية بعد؛ كلم مسؤول النظام عشان يربط الحساب بكليتك.
          </p>
        )}
      </AuthenticatedShellFrame>
    );
  }

  // Centre admin + reviewer (read-only): the faculties list.
  return (
    <AuthenticatedShellFrame pageTitleAr="الكليات">
      <FacultiesHomePage />
    </AuthenticatedShellFrame>
  );
}

function FacultyChecklistRoute() {
  const { facultyId } = useParams();
  if (!facultyId) return <Navigate to="/" replace />;
  return (
    <AuthenticatedShellFrame pageTitleAr="ملف الكلية">
      <FacultyChecklistPage facultyId={facultyId} />
    </AuthenticatedShellFrame>
  );
}

const routeLoadingFallback = (
  <div className="mx-auto max-w-[1360px] p-4 lg:p-8">
    <LoadingSkeleton count={3} />
  </div>
);

export function AppRoutes() {
  return (
    <Suspense fallback={routeLoadingFallback}>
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
        path="/faculties/:facultyId"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
              USER_ROLES.REVIEWER,
            ]}
          >
            <FacultyChecklistRoute />
          </ProtectedRoute>
        }
      />

      <Route
        path="/training"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
              USER_ROLES.REVIEWER,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="التدريب">
              <TrainingListPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/training/new"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="دورة جديدة">
              <TrainingCourseFormPage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/training/:courseId"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
              USER_ROLES.REVIEWER,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="الدورة التدريبية">
              <TrainingCoursePage />
            </AuthenticatedShellFrame>
          </ProtectedRoute>
        }
      />

      <Route
        path="/training/:courseId/edit"
        element={
          <ProtectedRoute
            allowedRoles={[
              USER_ROLES.CENTER_ADMIN,
              USER_ROLES.FACULTY_UNIT_DIRECTOR,
            ]}
          >
            <AuthenticatedShellFrame pageTitleAr="تعديل الدورة">
              <TrainingCourseFormPage />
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
    </Suspense>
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
