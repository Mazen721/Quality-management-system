import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Building2, Pencil, Plus, Power, Search, Trash2 } from 'lucide-react';
import type {
  CreateFacultyInput,
  FacultyDto,
  UpdateFacultyInput,
} from '@qms/shared';
import { ActiveStateBadge } from '@/components/shared/ActiveStateBadge';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { ApiClientError, apiRequest, fetchAllPages } from '@/lib/api-client';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import { ConfirmActionModal, FacultyFormModal } from './HierarchyModals';

export function FacultiesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingFaculty, setEditingFaculty] = useState<FacultyDto | null>(null);
  const [confirmState, setConfirmState] = useState<{
    mode: 'delete' | 'toggle';
    faculty: FacultyDto;
  } | null>(null);
  const [confirmErrorAr, setConfirmErrorAr] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search);
  const debouncedStatusFilter = useDebouncedValue(statusFilter);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', debouncedSearch, debouncedStatusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (debouncedStatusFilter !== 'all') {
        params.set('isActive', debouncedStatusFilter);
      }
      const qs = params.toString();
      const { items } = await fetchAllPages<FacultyDto>(
        qs ? `/faculties?${qs}` : '/faculties',
      );
      return items;
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['faculties'] }),
      queryClient.invalidateQueries({ queryKey: ['programs'] }),
    ]);

  const saveMutation = useMutation({
    mutationFn: async ({
      payload,
      facultyId,
    }: {
      payload: CreateFacultyInput | UpdateFacultyInput;
      facultyId?: string;
    }) => {
      if (facultyId) {
        await apiRequest(`/faculties/${facultyId}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/faculties', {
          method: 'POST',
          body: payload,
        });
      }
    },
    onSuccess: invalidate,
  });

  const confirmMutation = useMutation({
    mutationFn: async (target: { mode: 'delete' | 'toggle'; faculty: FacultyDto }) => {
      if (target.mode === 'delete') {
        await apiRequest(`/faculties/${target.faculty.id}`, {
          method: 'DELETE',
        });
      } else {
        await apiRequest(`/faculties/${target.faculty.id}`, {
          method: 'PATCH',
          body: { isActive: !target.faculty.isActive },
        });
      }
    },
    onSuccess: async () => {
      await invalidate();
      setConfirmState(null);
      setConfirmErrorAr(null);
    },
    onError: (err) => {
      setConfirmErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تنفيذ الإجراء المطلوب.',
      );
    },
  });

  const faculties = facultiesQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            إدارة الكليات
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            تعريف الكليات الأكاديمية والتحكم في حالة تفعيلها ضمن الهيكل المؤسسي.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingFaculty(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>إضافة كلية</span>
        </Button>
      </div>

      <div className="qms-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e2e8f0] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
              aria-hidden="true"
            />
            <Input
              aria-label="بحث في الكليات"
              placeholder="ابحث باسم الكلية أو الرمز..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="ps-9"
            />
          </div>

          <div className="flex items-center gap-2 sm:w-48">
            <Select
              aria-label="تصفية حسب الحالة"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'true' | 'false')
              }
            >
              <option value="all">جميع الحالات</option>
              <option value="true">الكليات النشطة</option>
              <option value="false">الكليات المعطلة</option>
            </Select>
          </div>
        </div>

        {facultiesQuery.isLoading ? (
          <div className="p-4">
            <LoadingSkeleton variant="rows" count={4} />
          </div>
        ) : facultiesQuery.isError ? (
          <div className="p-4">
            <EmptyStateCard
              icon={Building2}
              titleAr="تعذر تحميل قائمة الكليات"
              descriptionAr={
                facultiesQuery.error instanceof ApiClientError
                  ? facultiesQuery.error.messageAr
                  : 'حدث خطأ أثناء الاتصال بالخادم.'
              }
              actionLabelAr="إعادة المحاولة"
              onAction={() => void facultiesQuery.refetch()}
            />
          </div>
        ) : faculties.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={Building2}
              titleAr="لا توجد كليات مطابقة لمعايير البحث"
              descriptionAr="يمكنك إضافة كلية جديدة أو تعديل معايير التصفية الحالية."
              actionLabelAr="إضافة كلية"
              onAction={() => {
                setEditingFaculty(null);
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
                    <th className="px-4 py-3 text-start">الرمز</th>
                    <th className="px-4 py-3 text-start">اسم الكلية</th>
                    <th className="px-4 py-3 text-start">الوصف</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
                    <th className="px-4 py-3 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {faculties.map((faculty) => (
                    <tr
                      key={faculty.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-3.5">
                        <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                          <BidiText>{faculty.code}</BidiText>
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-navy-dark">
                        {faculty.nameAr}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3.5 text-[#475569]">
                        {faculty.descriptionAr || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <ActiveStateBadge
                          isActive={faculty.isActive}
                          activeLabelAr="نشطة"
                          inactiveLabelAr="معطلة"
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`تعديل ${faculty.nameAr}`}
                            onClick={() => {
                              setEditingFaculty(faculty);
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
                              setConfirmErrorAr(null);
                              setConfirmState({ mode: 'toggle', faculty });
                            }}
                          >
                            <Power className="h-4 w-4" aria-hidden="true" />
                            <span>{faculty.isActive ? 'تعطيل' : 'تفعيل'}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`حذف ${faculty.nameAr}`}
                            className="text-[#b91c1c] hover:bg-[#fee2e2]"
                            onClick={() => {
                              setConfirmErrorAr(null);
                              setConfirmState({ mode: 'delete', faculty });
                            }}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-3 p-3 md:hidden">
              {faculties.map((faculty) => (
                <article
                  key={faculty.id}
                  className="space-y-3 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                      <BidiText>{faculty.code}</BidiText>
                    </span>
                    <ActiveStateBadge
                      isActive={faculty.isActive}
                      activeLabelAr="نشطة"
                      inactiveLabelAr="معطلة"
                    />
                  </div>

                  <div>
                    <h2 className="text-[0.9375rem] font-bold text-navy-dark">
                      {faculty.nameAr}
                    </h2>
                    {faculty.descriptionAr ? (
                      <p className="mt-1 text-[0.8125rem] text-[#475569]">
                        {faculty.descriptionAr}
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
                        setEditingFaculty(faculty);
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
                        setConfirmErrorAr(null);
                        setConfirmState({ mode: 'toggle', faculty });
                      }}
                    >
                      <Power className="h-4 w-4" aria-hidden="true" />
                      <span>{faculty.isActive ? 'تعطيل' : 'تفعيل'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="icon"
                      aria-label={`حذف ${faculty.nameAr}`}
                      onClick={() => {
                        setConfirmErrorAr(null);
                        setConfirmState({ mode: 'delete', faculty });
                      }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </div>

      <FacultyFormModal
        open={formOpen}
        editingFaculty={editingFaculty}
        onClose={() => setFormOpen(false)}
        onSubmit={async (payload, facultyId) => {
          await saveMutation.mutateAsync({ payload, facultyId });
        }}
      />

      {confirmState ? (
        <ConfirmActionModal
          open
          titleAr={
            confirmState.mode === 'delete'
              ? 'تأكيد حذف الكلية'
              : confirmState.faculty.isActive
                ? 'تأكيد تعطيل الكلية'
                : 'تأكيد تفعيل الكلية'
          }
          messageAr={
            confirmState.mode === 'delete'
              ? `هل أنت متأكد من رغبتك في حذف «${confirmState.faculty.nameAr}»؟ لن يتم الحذف إذا كانت الكلية مرتبطة ببرامج أو مستخدمين أو سجلات سابقة.`
              : confirmState.faculty.isActive
                ? `سيؤدي تعطيل «${confirmState.faculty.nameAr}» إلى استبعادها من أحداث الرفع المستقبلية مع الحفاظ على جميع السجلات التاريخية.`
                : `سيتم إعادة تفعيل «${confirmState.faculty.nameAr}» في الهيكل المؤسسي.`
          }
          confirmLabelAr={
            confirmState.mode === 'delete'
              ? 'حذف نهائي'
              : confirmState.faculty.isActive
                ? 'تعطيل الكلية'
                : 'تفعيل الكلية'
          }
          confirmVariant={
            confirmState.mode === 'delete' || confirmState.faculty.isActive
              ? 'danger'
              : 'primary'
          }
          errorAr={confirmErrorAr}
          isBusy={confirmMutation.isPending}
          onClose={() => setConfirmState(null)}
          onConfirm={() => confirmMutation.mutate(confirmState)}
        />
      ) : null}
    </div>
  );
}
