import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, Power, Search, Users } from 'lucide-react';
import {
  USER_ROLES,
  USER_ROLE_LABELS_AR,
  USER_ROLE_VALUES,
  type CreateUserInput,
  type FacultyDto,
  type ResetUserPasswordInput,
  type UpdateUserInput,
  type UserDto,
  type UserRole,
} from '@qms/shared';
import { ActiveStateBadge } from '@/components/shared/ActiveStateBadge';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { ConfirmActionModal } from '@/features/hierarchy/HierarchyModals';
import { ApiClientError, apiRequest, fetchAllPages } from '@/lib/api-client';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { ResetPasswordModal, UserFormModal } from './UserFormModal';

export function UsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const [facultyFilter, setFacultyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDto | null>(null);
  const [resetTarget, setResetTarget] = useState<UserDto | null>(null);
  const [resetSuccessAr, setResetSuccessAr] = useState<string | null>(null);
  const [toggleTarget, setToggleTarget] = useState<UserDto | null>(null);
  const [toggleErrorAr, setToggleErrorAr] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search);
  const debouncedRoleFilter = useDebouncedValue(roleFilter);
  const debouncedFacultyFilter = useDebouncedValue(facultyFilter);
  const debouncedStatusFilter = useDebouncedValue(statusFilter);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', 'all-for-users'],
    queryFn: async () => {
      const { items } = await fetchAllPages<FacultyDto>('/faculties');
      return items;
    },
    refetchOnWindowFocus: false,
  });

  const usersQuery = useQuery({
    queryKey: [
      'users',
      debouncedSearch,
      debouncedRoleFilter,
      debouncedFacultyFilter,
      debouncedStatusFilter,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (debouncedRoleFilter) params.set('role', debouncedRoleFilter);
      if (debouncedFacultyFilter) {
        params.set('facultyId', debouncedFacultyFilter);
      }
      if (debouncedStatusFilter !== 'all') {
        params.set('isActive', debouncedStatusFilter);
      }
      const qs = params.toString();
      const { items } = await fetchAllPages<UserDto>(
        qs ? `/users?${qs}` : '/users',
      );
      return items;
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['users'] });

  const saveMutation = useMutation({
    mutationFn: async ({
      payload,
      userId,
    }: {
      payload: CreateUserInput | UpdateUserInput;
      userId?: string;
    }) => {
      if (userId) {
        await apiRequest(`/users/${userId}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/users', {
          method: 'POST',
          body: payload,
        });
      }
    },
    onSuccess: invalidate,
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async ({
      userId,
      payload,
    }: {
      userId: string;
      payload: ResetUserPasswordInput;
    }) => {
      const res = await apiRequest<{ messageAr: string }>(
        `/users/${userId}/reset-password`,
        {
          method: 'POST',
          body: payload,
        },
      );
      return res.data.messageAr;
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (target: UserDto) => {
      await apiRequest(`/users/${target.id}/status`, {
        method: 'PATCH',
        body: { isActive: !target.isActive },
      });
    },
    onSuccess: async () => {
      await invalidate();
      setToggleTarget(null);
      setToggleErrorAr(null);
    },
    onError: (err) => {
      setToggleErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحديث حالة الحساب.',
      );
    },
  });

  const faculties = facultiesQuery.data ?? [];
  const users = usersQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            إدارة المستخدمين والصلاحيات
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            إنشاء حسابات الكوادر المؤسسية وتعيين الأدوار والارتباط بالكليات.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingUser(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>إضافة مستخدم</span>
        </Button>
      </div>

      {resetSuccessAr ? (
        <div
          role="status"
          className="rounded-[10px] border border-[#86efac] bg-[#dcfce7] px-4 py-3 text-sm font-bold text-[#14532d]"
        >
          {resetSuccessAr}
        </div>
      ) : null}

      <div className="qms-card overflow-hidden">
        <div className="grid gap-3 border-b border-[#e2e8f0] p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
              aria-hidden="true"
            />
            <Input
              aria-label="بحث في المستخدمين"
              placeholder="ابحث بالاسم أو البريد..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="ps-9"
            />
          </div>

          <Select
            aria-label="تصفية حسب الدور"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as UserRole | '')}
          >
            <option value="">جميع الأدوار</option>
            {USER_ROLE_VALUES.map((role) => (
              <option key={role} value={role}>
                {USER_ROLE_LABELS_AR[role]}
              </option>
            ))}
          </Select>

          <Select
            aria-label="تصفية حسب الكلية"
            value={facultyFilter}
            onChange={(e) => setFacultyFilter(e.target.value)}
          >
            <option value="">جميع الكليات</option>
            {faculties.map((fac) => (
              <option key={fac.id} value={fac.id}>
                {fac.nameAr}
              </option>
            ))}
          </Select>

          <Select
            aria-label="تصفية حسب حالة التفعيل"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'true' | 'false')
            }
          >
            <option value="all">جميع الحالات</option>
            <option value="true">الحسابات النشطة</option>
            <option value="false">الحسابات المعطلة</option>
          </Select>
        </div>

        {usersQuery.isLoading ? (
          <div className="p-4">
            <LoadingSkeleton variant="rows" count={5} />
          </div>
        ) : usersQuery.isError ? (
          <div className="p-4">
            <EmptyStateCard
              icon={Users}
              titleAr="تعذر تحميل قائمة المستخدمين"
              descriptionAr={
                usersQuery.error instanceof ApiClientError
                  ? usersQuery.error.messageAr
                  : 'حدث خطأ أثناء الاتصال بالخادم.'
              }
              actionLabelAr="إعادة المحاولة"
              onAction={() => void usersQuery.refetch()}
            />
          </div>
        ) : users.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={Users}
              titleAr="لا يوجد مستخدمون مطابقون لمعايير البحث"
              descriptionAr="أضف مستخدماً جديداً أو عدّل خيارات التصفية."
              actionLabelAr="إضافة مستخدم"
              onAction={() => {
                setEditingUser(null);
                setFormOpen(true);
              }}
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                    <th className="px-4 py-3 text-start">الاسم الكامل</th>
                    <th className="px-4 py-3 text-start">البريد الإلكتروني</th>
                    <th className="px-4 py-3 text-start">المسمى والدور</th>
                    <th className="px-4 py-3 text-start">الكلية</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
                    <th className="px-4 py-3 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((user) => (
                    <tr
                      key={user.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-3.5 font-semibold text-navy-dark">
                        {user.fullNameAr}
                      </td>
                      <td className="px-4 py-3.5 text-[#475569]">
                        <BidiText>{user.email}</BidiText>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-medium text-navy">
                          {user.jobTitleAr}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-[#475569]">
                        {user.faculty?.nameAr ?? '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <ActiveStateBadge isActive={user.isActive} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingUser(user);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                            <span>تعديل</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setResetSuccessAr(null);
                              setResetTarget(user);
                            }}
                          >
                            <KeyRound className="h-4 w-4" aria-hidden="true" />
                            <span>كلمة المرور</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setToggleErrorAr(null);
                              setToggleTarget(user);
                            }}
                          >
                            <Power className="h-4 w-4" aria-hidden="true" />
                            <span>{user.isActive ? 'تعطيل' : 'تفعيل'}</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 p-3 md:hidden">
              {users.map((user) => (
                <article
                  key={user.id}
                  className="space-y-3 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                      {user.jobTitleAr}
                    </span>
                    <ActiveStateBadge isActive={user.isActive} />
                  </div>

                  <div className="min-w-0">
                    <h2 className="text-[0.9375rem] font-bold text-navy-dark">
                      {user.fullNameAr}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#475569]">
                      <BidiText truncate>{user.email}</BidiText>
                    </p>
                    {user.faculty?.nameAr ? (
                      <p className="mt-1 text-[0.8125rem] text-[#475569]">
                        الكلية: {user.faculty.nameAr}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[#f1f5f9] pt-2.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setEditingUser(user);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      <span>تعديل</span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                              setResetSuccessAr(null);
                              setResetTarget(user);
                            }}
                    >
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      <span>كلمة المرور</span>
                    </Button>
                    <Button
                      type="button"
                      variant={user.isActive ? 'danger' : 'primary'}
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        setToggleErrorAr(null);
                        setToggleTarget(user);
                      }}
                    >
                      <Power className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
                      </span>
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      <UserFormModal
        open={formOpen}
        editingUser={editingUser}
        faculties={faculties}
        onClose={() => setFormOpen(false)}
        onSubmit={async (payload, userId) => {
          await saveMutation.mutateAsync({ payload, userId });
        }}
      />

      <ResetPasswordModal
        user={resetTarget}
        onClose={() => setResetTarget(null)}
        onSubmit={async (userId, payload) => {
          const messageAr = await resetPasswordMutation.mutateAsync({
            userId,
            payload,
          });
          setResetSuccessAr(messageAr);
        }}
      />

      {toggleTarget ? (
        <ConfirmActionModal
          open
          titleAr={
            toggleTarget.isActive
              ? 'تأكيد تعطيل حساب المستخدم'
              : 'تأكيد تفعيل حساب المستخدم'
          }
          messageAr={
            toggleTarget.isActive
              ? `سيتم إبطال جلسة ${toggleTarget.fullNameAr} ومنعه من تسجيل الدخول فوراً${
                  toggleTarget.role === USER_ROLES.REVIEWER
                    ? '، مع تعليم أي تسليمات قيد المراجعة المسندة إليه لإعادة التوجيه من إدارة المركز.'
                    : '.'
                }`
              : `سيتم إعادة تفعيل حساب ${toggleTarget.fullNameAr} وتمكينه من تسجيل الدخول.`
          }
          confirmLabelAr={
            toggleTarget.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'
          }
          confirmVariant={toggleTarget.isActive ? 'danger' : 'primary'}
          errorAr={toggleErrorAr}
          isBusy={toggleStatusMutation.isPending}
          onClose={() => setToggleTarget(null)}
          onConfirm={() => toggleStatusMutation.mutate(toggleTarget)}
        />
      ) : null}
    </div>
  );
}
