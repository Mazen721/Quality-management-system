import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Search, UserPlus } from 'lucide-react';
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_STATUS_VALUES,
  type FacultyDto,
  type SubmissionDetailDto,
  type SubmissionDto,
} from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api-client';
import { AssignReviewerModal } from './AssignReviewerModal';
import { SubmissionsTableCard } from './SubmissionsTableCard';

export function CenterSubmissionsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [facultyId, setFacultyId] = useState('all');
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState(() => {
    const fromUrl = searchParams.get('status');
    return fromUrl &&
      (SUBMISSION_STATUS_VALUES as readonly string[]).includes(fromUrl)
      ? fromUrl
      : 'all';
  });
  const [overdueOnly, setOverdueOnly] = useState(
    () => searchParams.get('isOverdue') === 'true',
  );
  // Dashboard KPI cards deep-link here with ?statuses=A,B,C for the
  // in-progress group; keep only values that are real submission statuses.
  const [statusGroup, setStatusGroup] = useState(() => {
    const raw = searchParams.get('statuses');
    if (!raw) return '';
    return raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) =>
        (SUBMISSION_STATUS_VALUES as readonly string[]).includes(part),
      )
      .join(',');
  });
  const [reassignmentOnly, setReassignmentOnly] = useState(false);
  const [routingTarget, setRoutingTarget] = useState<SubmissionDto | null>(
    null,
  );
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', 'center-filter'],
    queryFn: async () => {
      const res = await apiRequest<FacultyDto[]>('/faculties?limit=100');
      return res.data;
    },
  });

  const submissionsQuery = useQuery({
    queryKey: [
      'submissions',
      'center',
      search,
      facultyId,
      status,
      statusGroup,
      reassignmentOnly,
      overdueOnly,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      if (facultyId !== 'all') params.set('facultyId', facultyId);
      if (statusGroup) params.set('statuses', statusGroup);
      else if (status !== 'all') params.set('status', status);
      if (reassignmentOnly) params.set('requiresReviewerReassignment', 'true');
      if (overdueOnly) params.set('isOverdue', 'true');
      const res = await apiRequest<SubmissionDto[]>(
        `/submissions?${params.toString()}`,
      );
      return res.data;
    },
  });

  const assignMutation = useMutation({
    mutationFn: async (params: {
      submissionId: string;
      reviewerId: string;
      noteAr: string | null;
    }) => {
      const res = await apiRequest<SubmissionDetailDto>(
        `/submissions/${params.submissionId}/assign-reviewer`,
        {
          method: 'PATCH',
          body: { reviewerId: params.reviewerId, noteAr: params.noteAr },
        },
      );
      return res.data;
    },
    onSuccess: async (updated, vars) => {
      // Apply the server's returned detail immediately so the assignment is
      // visibly confirmed, then refresh the lists — and say so on screen.
      // Discarding the response and relying on refetch alone made a
      // successful assignment look like nothing had happened.
      queryClient.setQueryData(
        ['submissions', 'detail', vars.submissionId],
        updated,
      );
      await queryClient.invalidateQueries({ queryKey: ['submissions'] });
      setFeedbackBanner('تم توجيه التسليم إلى المراجع بنجاح.');
    },
  });

  const faculties = facultiesQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          إدارة التسليمات وتوجيه المراجعين
        </h1>
        <p className="mt-0.5 text-sm text-[#475569]">
          فرز الوثائق المرفوعة وتوجيهها إلى المراجعين المختصين ومتابعة الاعتماد
          النهائي.
        </p>
      </div>

      {feedbackBanner ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[12px] border border-[#86efac] bg-[#dcfce7] px-4 py-3 text-sm font-semibold text-[#14532d]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedbackBanner}</span>
        </div>
      ) : null}

      <SubmissionsTableCard
        submissions={submissionsQuery.data ?? []}
        isLoading={submissionsQuery.isLoading}
        isError={submissionsQuery.isError}
        error={submissionsQuery.error}
        onRetry={() => void submissionsQuery.refetch()}
        emptyTitleAr="لا توجد تسليمات مطابقة لمعايير التصفية"
        emptyDescriptionAr="عدّل مرشحات البحث أو الحالة لاستعراض تسليمات الكليات والبرامج."
        showFacultyColumn
        showReviewerColumn
        actionLabelAr="التفاصيل والاعتماد"
        renderExtraActions={(item) => {
          const canRoute =
            !item.event.isClosed &&
            (item.status === SUBMISSION_STATUSES.UPLOADED_READY ||
              item.status === SUBMISSION_STATUSES.UNDER_REVIEW);
          if (!canRoute) return null;
          return (
            <Button
              type="button"
              variant={item.requiresReviewerReassignment ? 'gold' : 'primary'}
              size="sm"
              onClick={() => {
                setFeedbackBanner(null);
                setRoutingTarget(item);
              }}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>
                {item.assignedReviewerId ? 'إعادة التوجيه' : 'توجيه لمراجع'}
              </span>
            </Button>
          );
        }}
        filtersBar={
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-4">
              <div className="relative md:col-span-2">
                <Search
                  className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                  aria-hidden="true"
                />
                <Input
                  aria-label="بحث في التسليمات"
                  placeholder="ابحث بالحدث أو الكلية أو البرنامج..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="ps-9"
                />
              </div>

              <Select
                aria-label="تصفية حسب الكلية"
                value={facultyId}
                onChange={(e) => setFacultyId(e.target.value)}
              >
                <option value="all">كل الكليات</option>
                {faculties.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.nameAr}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="تصفية حسب الحالة"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setStatusGroup('');
                }}
              >
                <option value="all">كل الحالات</option>
                {SUBMISSION_STATUS_VALUES.map((val) => (
                  <option key={val} value={val}>
                    {SUBMISSION_STATUS_LABELS_AR[val]}
                  </option>
                ))}
              </Select>
            </div>

            {statusGroup ? (
              <p className="text-xs font-semibold text-[#475569]">
                بتعرض دلوقتي مجموعة حالات «لسه شغالة» جاية من لوحة الجامعة —
                اختيار أي حالة من قايمة الحالة فوق يلغي تصفية المجموعة.
              </p>
            ) : null}

            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-navy-dark">
              <input
                type="checkbox"
                checked={reassignmentOnly}
                onChange={(e) => setReassignmentOnly(e.target.checked)}
                className="h-4 w-4 accent-navy"
              />
              <span>عرض التسليمات التي تتطلب إعادة توجيه مراجع فقط</span>
            </label>
          </div>
        }
      />

      <AssignReviewerModal
        submission={routingTarget}
        onClose={() => setRoutingTarget(null)}
        onConfirm={async (params) => {
          await assignMutation.mutateAsync(params);
        }}
      />
    </div>
  );
}
