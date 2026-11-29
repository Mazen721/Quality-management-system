import { useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarClock,
  GraduationCap,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { USER_ROLES } from '@qms/shared';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import { ChangePasswordModal } from '@/features/auth/ChangePasswordModal';
import { LoginPage } from '@/features/auth/LoginPage';
import {
  ProtectedRoute,
  PublicOnlyRoute,
} from '@/features/auth/ProtectedRoute';
import { FacultiesPage } from '@/features/hierarchy/FacultiesPage';
import { ProgramsPage } from '@/features/hierarchy/ProgramsPage';
import { UsersPage } from '@/features/users/UsersPage';
import { AppShell } from '@/layouts/AppShell';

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
      <AppShell
        pageTitleAr={pageTitleAr}
        user={{
          fullNameAr: user.fullNameAr,
          role: user.role,
          jobTitleAr: user.jobTitleAr,
          facultyNameAr: user.faculty?.nameAr ?? null,
        }}
        onOpenNotifications={() => navigate('/notifications')}
        onChangePassword={() => setChangePasswordOpen(true)}
        onLogout={() => {
          void logout().then(() => navigate('/login', { replace: true }));
        }}
      >
        {children}
      </AppShell>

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

  return (
    <AuthenticatedShellFrame pageTitleAr="لوحة المتابعة">
      <Card>
        <CardHeader>
          <CardTitle>مرحباً، {user.fullNameAr}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-[#475569]">
          <p>
            الدور الوظيفي:{' '}
            <strong className="text-navy-dark">{user.jobTitleAr}</strong>
          </p>
          {user.faculty ? (
            <p>
              الكلية المرتبطة:{' '}
              <strong className="text-navy-dark">{user.faculty.nameAr}</strong>
            </p>
          ) : null}
          <p className="pt-2 text-xs text-[#64748b]">
            تم تفعيل المصادقة وإدارة الصلاحيات والهيكل المؤسسي بنجاح.
          </p>
        </CardContent>
      </Card>
    </AuthenticatedShellFrame>
  );
}

function UpcomingModulePage({
  pageTitleAr,
  descriptionAr,
}: {
  pageTitleAr: string;
  descriptionAr: string;
}) {
  return (
    <AuthenticatedShellFrame pageTitleAr={pageTitleAr}>
      <EmptyStateCard
        icon={CalendarClock}
        titleAr={pageTitleAr}
        descriptionAr={descriptionAr}
      />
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
            <UpcomingModulePage
              pageTitleAr="أحداث رفع الوثائق"
              descriptionAr="سيتم إتاحة إنشاء ومتابعة أحداث الرفع في المرحلة التنفيذية القادمة."
            />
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
            <UpcomingModulePage
              pageTitleAr="إدارة التسليمات والوثائق"
              descriptionAr="سيتم إتاحة رفع الإصدارات ومراجعتها في المرحلة الرابعة."
            />
          </ProtectedRoute>
        }
      />

      <Route
        path="/reviews"
        element={
          <ProtectedRoute allowedRoles={[USER_ROLES.REVIEWER]}>
            <UpcomingModulePage
              pageTitleAr="المراجعات المسندة"
              descriptionAr="ستظهر هنا قائمة الوثائق المسندة إليك للمراجعة الفنية."
            />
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
            <UpcomingModulePage
              pageTitleAr="التقارير والتصدير"
              descriptionAr="سيتم إتاحة تصدير تقارير Excel وPDF في المرحلة السادسة."
            />
          </ProtectedRoute>
        }
      />

      <Route
        path="/audit-logs"
        element={
          <ProtectedRoute
            allowedRoles={[USER_ROLES.SYSTEM_ADMIN, USER_ROLES.CENTER_ADMIN]}
          >
            <UpcomingModulePage
              pageTitleAr="سجل التدقيق"
              descriptionAr="يتم تسجيل جميع العمليات حالياً في قاعدة البيانات وسيتم إتاحة واجهة الاستعراض في المرحلة السادسة."
            />
          </ProtectedRoute>
        }
      />

      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <UpcomingModulePage
              pageTitleAr="مركز الإشعارات"
              descriptionAr="سيتم تفعيل الإشعارات اللحظية والبريدية في المرحلة الخامسة."
            />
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
