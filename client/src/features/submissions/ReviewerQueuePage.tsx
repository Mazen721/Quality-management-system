import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import type { SubmissionDto } from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { apiRequest } from '@/lib/api-client';
import { SubmissionsTableCard } from './SubmissionsTableCard';

type ReviewBucket = 'pending' | 'completed' | 'all';

export function ReviewerQueuePage() {
  const { user } = useAuth();
  const [bucket, setBucket] = useState<ReviewBucket>('pending');
  const [search, setSearch] = useState('');

  const submissionsQuery = useQuery({
    // The queue is this reviewer's worklist: scope the key to the user and
    // always refetch on mount so a freshly assigned submission can never be
    // hidden behind a stale cached empty list.
    queryKey: ['submissions', 'reviewer', user?.id ?? 'anonymous', bucket, search],
    staleTime: 0,
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '50' });
      if (bucket !== 'all') params.set('reviewBucket', bucket);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<SubmissionDto[]>(
        `/submissions?${params.toString()}`,
      );
      return res.data;
    },
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          قائمة المراجعات المسندة
        </h1>
        <p className="mt-0.5 text-sm text-[#475569]">
          الوثائق الموجهة إليك من إدارة مركز الجودة للفحص الفني وتدوين القرار.
        </p>
      </div>

      <SubmissionsTableCard
        submissions={submissionsQuery.data ?? []}
        isLoading={submissionsQuery.isLoading}
        isError={submissionsQuery.isError}
        error={submissionsQuery.error}
        onRetry={() => void submissionsQuery.refetch()}
        emptyTitleAr={
          bucket === 'pending'
            ? 'لا توجد مراجعات قيد الانتظار حالياً'
            : 'لا توجد تسليمات مسندة في هذا التصنيف'
        }
        emptyDescriptionAr="ستظهر الوثائق هنا فور توجيهها إليك من إدارة مركز الجودة."
        showFacultyColumn
        actionLabelAr="مراجعة الوثيقة"
        filtersBar={
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={bucket === 'pending' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setBucket('pending')}
              >
                تحت المراجعة
              </Button>
              <Button
                type="button"
                variant={bucket === 'completed' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setBucket('completed')}
              >
                المراجعات المكتملة
              </Button>
              <Button
                type="button"
                variant={bucket === 'all' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setBucket('all')}
              >
                الكل
              </Button>
            </div>

            <div className="relative md:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <Input
                aria-label="بحث في المراجعات المسندة"
                placeholder="ابحث بعنوان الحدث أو الكلية..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="ps-9"
              />
            </div>
          </div>
        }
      />
    </div>
  );
}
