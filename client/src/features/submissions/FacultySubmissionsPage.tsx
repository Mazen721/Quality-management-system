import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import {
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_STATUS_VALUES,
  type ProgramDto,
  type SubmissionDto,
} from '@qms/shared';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api-client';
import { SubmissionsTableCard } from './SubmissionsTableCard';

export function FacultySubmissionsPage() {
  const [search, setSearch] = useState('');
  const [programId, setProgramId] = useState('all');
  const [status, setStatus] = useState('all');
  const [overdueFilter, setOverdueFilter] = useState('all');

  const programsQuery = useQuery({
    queryKey: ['programs', 'faculty-scope'],
    queryFn: async () => {
      const res = await apiRequest<ProgramDto[]>('/programs?limit=100');
      return res.data;
    },
  });

  const submissionsQuery = useQuery({
    queryKey: [
      'submissions',
      'faculty',
      search,
      programId,
      status,
      overdueFilter,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (programId !== 'all') params.set('programId', programId);
      if (status !== 'all') params.set('status', status);
      if (overdueFilter !== 'all') params.set('isOverdue', overdueFilter);
      const res = await apiRequest<SubmissionDto[]>(
        `/submissions?${params.toString()}`,
      );
      return res.data;
    },
  });

  const programs = programsQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          وثائق وتسليمات الكلية
        </h1>
        <p className="mt-0.5 text-sm text-[#475569]">
          متابعة الطلبات المطلوبة على مستوى الكلية والبرامج الأكاديمية التابعة
          لها ورفع الإصدارات.
        </p>
      </div>

      <SubmissionsTableCard
        submissions={submissionsQuery.data ?? []}
        isLoading={submissionsQuery.isLoading}
        isError={submissionsQuery.isError}
        error={submissionsQuery.error}
        onRetry={() => void submissionsQuery.refetch()}
        emptyTitleAr="لا توجد تسليمات مطابقة لمعايير التصفية"
        emptyDescriptionAr="ستظهر هنا جميع طلبات الوثائق المرتبطة بكليتك وبرامجها فور إعلانها من مركز الجودة."
        actionLabelAr="فتح ورفع الوثيقة"
        filtersBar={
          <div className="grid gap-3 md:grid-cols-5">
            <div className="relative md:col-span-2">
              <Search
                className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <Input
                aria-label="بحث في وثائق الكلية"
                placeholder="ابحث بعنوان الحدث أو البرنامج..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ps-9"
              />
            </div>

            <Select
              aria-label="تصفية حسب البرنامج الأكاديمي"
              value={programId}
              onChange={(e) => setProgramId(e.target.value)}
            >
              <option value="all">الكلية وجميع البرامج</option>
              {programs.map((prog) => (
                <option key={prog.id} value={prog.id}>
                  {prog.nameAr}
                </option>
              ))}
            </Select>

            <Select
              aria-label="تصفية حسب حالة التسليم"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">كل الحالات</option>
              {SUBMISSION_STATUS_VALUES.map((val) => (
                <option key={val} value={val}>
                  {SUBMISSION_STATUS_LABELS_AR[val]}
                </option>
              ))}
            </Select>

            <Select
              aria-label="تصفية حسب التأخير"
              value={overdueFilter}
              onChange={(e) => setOverdueFilter(e.target.value)}
            >
              <option value="all">الكل (متأخر وغير متأخر)</option>
              <option value="true">المتأخرة فقط</option>
              <option value="false">غير المتأخرة</option>
            </Select>
          </div>
        }
      />
    </div>
  );
}
