import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { ApiClientError } from '@/lib/api-client';
import { fetchChecklistHome } from './checklist.api';
import { facultyHint } from './checklist-format';
import { CountsLine, ProgressBar } from './checklist-ui';

export function FacultiesHomePage() {
  const homeQuery = useQuery({
    queryKey: ['checklist-home'],
    queryFn: fetchChecklistHome,
    refetchOnWindowFocus: false,
  });

  if (homeQuery.isPending) {
    return (
      <div className="mx-auto max-w-[1180px]">
        <div className="mb-5 h-8 w-48 animate-pulse rounded bg-[#e2e8f0]" />
        <LoadingSkeleton count={4} />
      </div>
    );
  }

  if (homeQuery.isError) {
    const message =
      homeQuery.error instanceof ApiClientError
        ? homeQuery.error.messageAr
        : 'تعذر تحميل الكليات، حاول مرة أخرى.';
    return (
      <div className="mx-auto max-w-xl rounded-[18px] border border-[#f3b8c6] bg-[#fff1f2] p-6 text-center">
        <p className="font-bold text-[#be123c]">{message}</p>
        <button
          type="button"
          onClick={() => void homeQuery.refetch()}
          className="mt-4 rounded-[11px] bg-navy px-5 py-2.5 font-extrabold text-white hover:bg-navy-light"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const { university, faculties } = homeQuery.data;

  return (
    <div className="mx-auto max-w-[1180px]">
      <div className="mb-5">
        <h1 className="text-2xl font-black text-navy lg:text-[30px]">
          كليات الجامعة
        </h1>
        <p className="mt-1 font-semibold text-[#64748b]">
          اختار كلية عشان تشوف ملفها وبنودها
        </p>
      </div>

      <section className="mb-6 flex flex-col gap-4 rounded-[20px] bg-gradient-to-l from-navy to-navy-light p-6 text-white shadow-card-hover sm:flex-row sm:items-center sm:gap-8 lg:p-7">
        <div className="tabular-nums text-5xl font-black leading-none text-gold-light lg:text-[58px]">
          {university.percentage}%
        </div>
        <div className="flex-1">
          <p className="text-[17px] font-extrabold">النسبة الإجمالية للجامعة</p>
          <p className="mt-0.5 text-sm font-semibold text-[#c3d3e4]">
            نسبة البنود المعتمدة في كل الكليات · مرفوع{' '}
            <span className="tabular-nums">
              {university.uploaded} من {university.total}
            </span>{' '}
            بند
          </p>
          <div className="mt-3">
            <ProgressBar percentage={university.percentage} onDark />
          </div>
        </div>
      </section>

      {faculties.length === 0 ? (
        <p className="rounded-[18px] border border-[#e2e8f0] bg-white p-10 text-center font-bold text-[#64748b]">
          لا توجد كليات مفعّلة بعد؛ مسؤول النظام يضيف الكليات من شاشة الإعداد.
        </p>
      ) : (
        <section className="grid gap-4 md:grid-cols-2">
          {faculties.map((faculty) => {
            const hint = facultyHint(faculty.counts);
            return (
              <article
                key={faculty.facultyId}
                className="flex flex-col gap-3 rounded-[18px] border border-[#e2e8f0] bg-white p-5 shadow-card lg:p-6"
              >
                <div className="flex items-start gap-4">
                  <h2 className="flex-1 text-[19px] font-black leading-snug text-navy">
                    {faculty.facultyNameAr}
                  </h2>
                  <div className="tabular-nums text-[34px] font-black leading-none text-navy">
                    {faculty.counts.percentage}
                    <small className="text-[17px] text-gold">%</small>
                  </div>
                </div>
                <ProgressBar percentage={faculty.counts.percentage} />
                <CountsLine counts={faculty.counts} />
                <div className="flex items-center gap-3">
                  <span
                    className={`rounded-full px-3 py-1 text-[13px] font-extrabold ${hint.className}`}
                  >
                    {hint.labelAr}
                  </span>
                  <Link
                    to={`/faculties/${faculty.facultyId}`}
                    className="ms-auto inline-flex items-center gap-2 rounded-[12px] bg-navy px-5 py-2.5 font-extrabold text-white transition-colors hover:bg-navy-light"
                  >
                    دخول الكلية
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
