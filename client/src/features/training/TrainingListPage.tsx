import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  MapPin,
  Paperclip,
  Plus,
  Star,
  User,
} from 'lucide-react';
import {
  TRAINING_AUDIENCE_LABELS_AR,
  TRAINING_LIST_FILTERS,
  type TrainingListFilter,
} from '@qms/shared';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { ApiClientError } from '@/lib/api-client';
import { fetchTrainingCourses } from './training.api';
import {
  courseStateChip,
  formatTrainingDateTime,
  scopeLabelAr,
} from './training-format';

const FILTERS: Array<{ value: TrainingListFilter; labelAr: string }> = [
  { value: TRAINING_LIST_FILTERS.ALL, labelAr: 'الكل' },
  { value: TRAINING_LIST_FILTERS.UPCOMING, labelAr: 'القادمة' },
  { value: TRAINING_LIST_FILTERS.PAST, labelAr: 'المنتهية' },
  { value: TRAINING_LIST_FILTERS.MY_DRAFTS, labelAr: 'مسوداتي' },
];

export function TrainingListPage() {
  const [filter, setFilter] = useState<TrainingListFilter>(
    TRAINING_LIST_FILTERS.ALL,
  );
  const [page, setPage] = useState(1);
  const listQuery = useQuery({
    queryKey: ['training-courses', filter, page],
    queryFn: () => fetchTrainingCourses(filter, page),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  if (listQuery.isPending) {
    return (
      <div className="mx-auto max-w-[1180px]">
        <div className="mb-5 h-8 w-40 animate-pulse rounded bg-[#e2e8f0]" />
        <LoadingSkeleton count={4} />
      </div>
    );
  }

  if (listQuery.isError) {
    const message =
      listQuery.error instanceof ApiClientError
        ? listQuery.error.messageAr
        : 'تعذر تحميل الدورات التدريبية، حاول مرة أخرى.';
    return (
      <div className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center">
        <p className="font-bold text-[#be123c]">{message}</p>
        <button
          type="button"
          onClick={() => void listQuery.refetch()}
          className="mt-4 rounded-[11px] bg-navy px-5 py-2.5 font-extrabold text-white hover:bg-navy-light"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { courses, permissions } = listQuery.data.data;
  const meta = listQuery.data.meta;
  const visibleFilters = permissions.canCreate
    ? FILTERS
    : FILTERS.filter(
        (item) => item.value !== TRAINING_LIST_FILTERS.MY_DRAFTS,
      );

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-black text-navy lg:text-[30px]">
            التدريب
          </h1>
          <p className="mt-1 font-semibold text-[#64748b]">
            الدورات التدريبية المعلنة في نطاقك
          </p>
        </div>
        {permissions.canCreate ? (
          <Link
            to="/training/new"
            className="inline-flex items-center gap-2 rounded-[12px] bg-navy px-5 py-2.5 font-extrabold text-white transition-colors hover:bg-navy-light"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            دورة جديدة
          </Link>
        ) : null}
      </div>

      <div
        className="mb-5 flex flex-wrap gap-2"
        role="tablist"
        aria-label="تصفية الدورات"
      >
        {visibleFilters.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={filter === item.value}
            onClick={() => {
              setFilter(item.value);
              setPage(1);
            }}
            className={
              filter === item.value
                ? 'inline-flex min-h-11 items-center justify-center rounded-full bg-navy px-4 py-2 text-sm font-extrabold text-white'
                : 'inline-flex min-h-11 items-center justify-center rounded-full border border-[#e2e8f0] bg-white px-4 py-2 text-sm font-bold text-navy hover:bg-navy-tint'
            }
          >
            {item.labelAr}
          </button>
        ))}
      </div>

      {courses.length === 0 ? (
        <p className="rounded-[18px] border border-[#e2e8f0] bg-white p-10 text-center font-bold text-[#64748b]">
          {filter === TRAINING_LIST_FILTERS.MY_DRAFTS
            ? 'ما عندكش مسودات دورات دلوقتي.'
            : 'لا توجد دورات تدريبية في نطاقك بعد.'}
        </p>
      ) : (
        <section className="grid gap-4 md:grid-cols-2">
          {courses.map((course) => {
            const chip = courseStateChip(course);
            return (
              <article
                key={course.id}
                className="flex flex-col gap-3 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-6"
              >
                <div className="flex items-start gap-3">
                  <h2 className="flex-1 text-[19px] font-black leading-snug text-navy">
                    {course.titleAr}
                  </h2>
                  <span
                    className={`rounded-full px-3 py-1 text-[13px] font-extrabold ${chip.className}`}
                  >
                    {chip.labelAr}
                  </span>
                </div>
                <div className="space-y-1.5 text-sm font-semibold text-[#475569]">
                  <p className="flex items-center gap-2">
                    <CalendarDays
                      className="h-4 w-4 shrink-0 text-gold"
                      aria-hidden="true"
                    />
                    {formatTrainingDateTime(course.startsAt)}
                  </p>
                  <p className="flex items-center gap-2">
                    <User
                      className="h-4 w-4 shrink-0 text-gold"
                      aria-hidden="true"
                    />
                    المحاضر: {course.lecturerNameAr}
                  </p>
                  {course.placeAr ? (
                    <p className="flex items-center gap-2">
                      <MapPin
                        className="h-4 w-4 shrink-0 text-gold"
                        aria-hidden="true"
                      />
                      {course.placeAr}
                    </p>
                  ) : null}
                </div>
                <p className="text-sm font-bold text-navy">
                  {scopeLabelAr(course)}
                  <span className="font-semibold text-[#64748b]">
                    {' '}
                    · الفئة المستهدفة:{' '}
                    {TRAINING_AUDIENCE_LABELS_AR[course.audience]}
                  </span>
                </p>
                <div className="mt-auto flex items-center gap-3">
                  {course.overallAverage !== null ? (
                    <span className="inline-flex items-center gap-1 text-sm font-extrabold text-navy">
                      <Star
                        className="h-4 w-4 fill-gold text-gold"
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">
                        {course.overallAverage}
                      </span>
                      <span className="font-semibold text-[#64748b]">
                        ({course.evaluatorsCount} تقييم)
                      </span>
                    </span>
                  ) : null}
                  {course.attachmentsCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#64748b]">
                      <Paperclip className="h-4 w-4" aria-hidden="true" />
                      <span className="tabular-nums">
                        {course.attachmentsCount}
                      </span>{' '}
                      مرفق
                    </span>
                  ) : null}
                  <Link
                    to={`/training/${course.id}`}
                    className="ms-auto inline-flex items-center gap-2 rounded-[12px] bg-navy px-5 py-2.5 font-extrabold text-white transition-colors hover:bg-navy-light"
                  >
                    فتح الدورة
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {meta && meta.totalPages > 1 ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#e2e8f0] bg-white px-4 py-3">
          <span className="tabular-nums text-sm text-[#475569]">
            صفحة {meta.page} من {meta.totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[40px] items-center justify-center rounded-[11px] border-[1.5px] border-[#e2e8f0] bg-white px-4 py-2 text-sm font-extrabold text-navy transition-colors hover:bg-navy-tint disabled:cursor-not-allowed disabled:opacity-60"
            >
              السابق
            </button>
            <button
              type="button"
              disabled={page >= meta.totalPages}
              onClick={() =>
                setPage((p) => Math.min(meta.totalPages, p + 1))
              }
              className="inline-flex min-h-[40px] items-center justify-center rounded-[11px] border-[1.5px] border-[#e2e8f0] bg-white px-4 py-2 text-sm font-extrabold text-navy transition-colors hover:bg-navy-tint disabled:cursor-not-allowed disabled:opacity-60"
            >
              التالي
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
