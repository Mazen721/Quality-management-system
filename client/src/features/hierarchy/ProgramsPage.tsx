import { useState } from 'react';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { GraduationCap, Pencil, Plus, Power, Search, Trash2 } from 'lucide-react';
import type {
  CreateProgramInput,
  FacultyDto,
  ProgramDto,
  UpdateProgramInput,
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
import { ConfirmActionModal, ProgramFormModal } from './HierarchyModals';

export function ProgramsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [facultyFilter, setFacultyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingProgram, setEditingProgram] = useState<ProgramDto | null>(null);
  const [confirmState, setConfirmState] = useState<{
    mode: 'delete' | 'toggle';
    program: ProgramDto;
  } | null>(null);
  const [confirmErrorAr, setConfirmErrorAr] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search);
  const debouncedFacultyFilter = useDebouncedValue(facultyFilter);
  const debouncedStatusFilter = useDebouncedValue(statusFilter);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', 'all-for-select'],
    queryFn: async () => {
      const { items } = await fetchAllPages<FacultyDto>('/faculties');
      return items;
    },
    refetchOnWindowFocus: false,
  });

  const programsQuery = useQuery({
    queryKey: [
      'programs',
      debouncedSearch,
      debouncedFacultyFilter,
      debouncedStatusFilter,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (debouncedFacultyFilter) {
        params.set('facultyId', debouncedFacultyFilter);
      }
      if (debouncedStatusFilter !== 'all') {
        params.set('isActive', debouncedStatusFilter);
      }
      const qs = params.toString();
      const { items } = await fetchAllPages<ProgramDto>(
        qs ? `/programs?${qs}` : '/programs',
      );
      return items;
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['programs'] });

  const saveMutation = useMutation({
    mutationFn: async ({
      payload,
      programId,
    }: {
      payload: CreateProgramInput | UpdateProgramInput;
      programId?: string;
    }) => {
      if (programId) {
        await apiRequest(`/programs/${programId}`, {
          method: 'PATCH',
          body: payload,
        });
      } else {
        await apiRequest('/programs', {
          method: 'POST',
          body: payload,
        });
      }
    },
    onSuccess: invalidate,
  });

  const confirmMutation = useMutation({
    mutationFn: async (target: { mode: 'delete' | 'toggle'; program: ProgramDto }) => {
      if (target.mode === 'delete') {
        await apiRequest(`/programs/${target.program.id}`, {
          method: 'DELETE',
        });
      } else {
        await apiRequest(`/programs/${target.program.id}`, {
          method: 'PATCH',
          body: { isActive: !target.program.isActive },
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
  const programs = programsQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            إدارة البرامج الأكاديمية
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            إدارة البرامج الأكاديمية التابعة لكل كلية وحالة تفعيلها في منظومة الجودة.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingProgram(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>إضافة برنامج</span>
        </Button>
      </div>

      <div className="qms-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#e2e8f0] p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
              aria-hidden="true"
            />
            <Input
              aria-label="بحث في البرامج الأكاديمية"
              placeholder="ابحث باسم البرنامج أو الرمز..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="ps-9"
            />
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:w-[400px]">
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
              aria-label="تصفية حسب الحالة"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'true' | 'false')
              }
            >
              <option value="all">جميع الحالات</option>
              <option value="true">البرامج النشطة</option>
              <option value="false">البرامج المعطلة</option>
            </Select>
          </div>
        </div>

        {programsQuery.isLoading ? (
          <div className="p-4">
            <LoadingSkeleton variant="rows" count={4} />
          </div>
        ) : programsQuery.isError ? (
          <div className="p-4">
            <EmptyStateCard
              icon={GraduationCap}
              titleAr="تعذر تحميل البرامج الأكاديمية"
              descriptionAr={
                programsQuery.error instanceof ApiClientError
                  ? programsQuery.error.messageAr
                  : 'حدث خطأ أثناء الاتصال بالخادم.'
              }
              actionLabelAr="إعادة المحاولة"
              onAction={() => void programsQuery.refetch()}
            />
          </div>
        ) : programs.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={GraduationCap}
              titleAr="لا توجد برامج أكاديمية مطابقة لمعايير البحث"
              descriptionAr="أضف برنامجاً أكاديمياً جديداً أو عدّل خيارات التصفية."
              actionLabelAr="إضافة برنامج"
              onAction={() => {
                setEditingProgram(null);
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
                    <th className="px-4 py-3 text-start">اسم البرنامج</th>
                    <th className="px-4 py-3 text-start">الكلية</th>
                    <th className="px-4 py-3 text-start">الدرجة</th>
                    <th className="px-4 py-3 text-start">الحالة</th>
                    <th className="px-4 py-3 text-end">الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {programs.map((program) => (
                    <tr
                      key={program.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="px-4 py-3.5">
                        <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                          <BidiText>{program.code}</BidiText>
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-navy-dark">
                        {program.nameAr}
                      </td>
                      <td className="px-4 py-3.5 text-[#475569]">
                        {program.faculty?.nameAr ?? '—'}
                      </td>
                      <td className="px-4 py-3.5 text-[#475569]">
                        {program.degreeTypeAr}
                      </td>
                      <td className="px-4 py-3.5">
                        <ActiveStateBadge isActive={program.isActive} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingProgram(program);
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
                              setConfirmState({ mode: 'toggle', program });
                            }}
                          >
                            <Power className="h-4 w-4" aria-hidden="true" />
                            <span>{program.isActive ? 'تعطيل' : 'تفعيل'}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`حذف ${program.nameAr}`}
                            className="text-[#b91c1c] hover:bg-[#fee2e2]"
                            onClick={() => {
                              setConfirmErrorAr(null);
                              setConfirmState({ mode: 'delete', program });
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
              {programs.map((program) => (
                <article
                  key={program.id}
                  className="space-y-3 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-[6px] bg-navy-tint px-2.5 py-1 text-xs font-bold text-navy">
                      <BidiText>{program.code}</BidiText>
                    </span>
                    <ActiveStateBadge isActive={program.isActive} />
                  </div>

                  <div>
                    <h2 className="text-[0.9375rem] font-bold text-navy-dark">
                      {program.nameAr}
                    </h2>
                    <div className="mt-1 grid grid-cols-2 gap-2 text-[0.8125rem] text-[#475569]">
                      <span className="truncate">
                        الكلية: {program.faculty?.nameAr ?? '—'}
                      </span>
                      <span className="truncate">
                        الدرجة: {program.degreeTypeAr}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[#f1f5f9] pt-2.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setEditingProgram(program);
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
                        setConfirmState({ mode: 'toggle', program });
                      }}
                    >
                      <Power className="h-4 w-4" aria-hidden="true" />
                      <span>{program.isActive ? 'تعطيل' : 'تفعيل'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="icon"
                      aria-label={`حذف ${program.nameAr}`}
                      onClick={() => {
                        setConfirmErrorAr(null);
                        setConfirmState({ mode: 'delete', program });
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

      <ProgramFormModal
        open={formOpen}
        editingProgram={editingProgram}
        faculties={faculties}
        onClose={() => setFormOpen(false)}
        onSubmit={async (payload, programId) => {
          await saveMutation.mutateAsync({ payload, programId });
        }}
      />

      {confirmState ? (
        <ConfirmActionModal
          open
          titleAr={
            confirmState.mode === 'delete'
              ? 'تأكيد حذف البرنامج الأكاديمي'
              : confirmState.program.isActive
                ? 'تأكيد تعطيل البرنامج'
                : 'تأكيد تفعيل البرنامج'
          }
          messageAr={
            confirmState.mode === 'delete'
              ? `هل أنت متأكد من حذف «${confirmState.program.nameAr}»؟ لن يتم الحذف إذا كان مرتبطاً بأحداث أو تسليمات.`
              : confirmState.program.isActive
                ? `سيؤدي تعطيل «${confirmState.program.nameAr}» إلى إيقاف استهدافه في الأحداث الجديدة دون المساس بالتاريخ السابق.`
                : `سيتم إعادة تفعيل «${confirmState.program.nameAr}» في المنظومة.`
          }
          confirmLabelAr={
            confirmState.mode === 'delete'
              ? 'حذف نهائي'
              : confirmState.program.isActive
                ? 'تعطيل البرنامج'
                : 'تفعيل البرنامج'
          }
          confirmVariant={
            confirmState.mode === 'delete' || confirmState.program.isActive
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
