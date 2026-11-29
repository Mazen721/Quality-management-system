import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  RotateCcw,
} from 'lucide-react';
import {
  DOCUMENT_CATEGORY_PRESETS_AR,
  EVENT_PRIORITY_LABELS_AR,
  EVENT_PRIORITY_VALUES,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_STATUS_VALUES,
  USER_ROLES,
  type EventDto,
  type FacultyDto,
  type ProgramDto,
} from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/features/auth/useAuth';
import { ApiClientError, apiFetchBlob, apiRequest } from '@/lib/api-client';
import { triggerBlobDownload } from '@/lib/download';

export function ReportsPage() {
  const { user } = useAuth();
  const isCenterAdmin = user?.role === USER_ROLES.CENTER_ADMIN;

  const [level, setLevel] = useState('ALL');
  const [facultyId, setFacultyId] = useState(
    isCenterAdmin ? 'ALL' : (user?.faculty?.id ?? 'ALL'),
  );
  const [programId, setProgramId] = useState('ALL');
  const [eventId, setEventId] = useState('ALL');
  const [documentCategoryAr, setDocumentCategoryAr] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [priority, setPriority] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exportingFormat, setExportingFormat] = useState<
    'excel' | 'pdf' | null
  >(null);
  const [exportErrorAr, setExportErrorAr] = useState<string | null>(null);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', 'reports-filter'],
    enabled: isCenterAdmin,
    queryFn: async () => {
      const res = await apiRequest<FacultyDto[]>('/faculties?limit=100');
      return res.data;
    },
  });

  const programsQuery = useQuery({
    queryKey: ['programs', 'reports-filter', facultyId],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: '100' });
      if (facultyId !== 'ALL') {
        params.set('facultyId', facultyId);
      }
      const res = await apiRequest<ProgramDto[]>(
        `/programs?${params.toString()}`,
      );
      return res.data;
    },
  });

  const eventsQuery = useQuery({
    queryKey: ['events', 'reports-filter'],
    queryFn: async () => {
      const res = await apiRequest<EventDto[]>('/events?limit=100');
      return res.data;
    },
  });

  function buildFilterQueryString(): string {
    const params = new URLSearchParams();
    if (level !== 'ALL') params.set('level', level);
    if (isCenterAdmin && facultyId !== 'ALL') {
      params.set('facultyId', facultyId);
    }
    if (programId !== 'ALL') params.set('programId', programId);
    if (eventId !== 'ALL') params.set('eventId', eventId);
    if (documentCategoryAr !== 'ALL') {
      params.set('documentCategoryAr', documentCategoryAr);
    }
    if (status !== 'ALL') params.set('status', status);
    if (priority !== 'ALL') params.set('priority', priority);
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    return params.toString();
  }

  async function handleExport(format: 'excel' | 'pdf'): Promise<void> {
    setExportErrorAr(null);
    setExportingFormat(format);
    try {
      const qs = buildFilterQueryString();
      const suffix = qs ? `?${qs}` : '';
      const blob = await apiFetchBlob(`/reports/submissions/${format}${suffix}`);
      const extension = format === 'excel' ? 'xlsx' : 'pdf';
      triggerBlobDownload(blob, `تقرير_التسليمات_الجودة.${extension}`);
    } catch (err) {
      setExportErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر إنشاء التقرير، يرجى المحاولة مرة أخرى.',
      );
    } finally {
      setExportingFormat(null);
    }
  }

  function handleReset(): void {
    setLevel('ALL');
    setFacultyId(isCenterAdmin ? 'ALL' : (user?.faculty?.id ?? 'ALL'));
    setProgramId('ALL');
    setEventId('ALL');
    setDocumentCategoryAr('ALL');
    setStatus('ALL');
    setPriority('ALL');
    setFromDate('');
    setToDate('');
    setExportErrorAr(null);
  }

  const faculties = facultiesQuery.data ?? [];
  const programs = programsQuery.data ?? [];
  const events = eventsQuery.data ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
          مركز التقارير والتصدير المؤسسي
        </h1>
        <p className="mt-0.5 text-sm text-[#475569]">
          تخصيص وتصدير تقارير الالتزام والوثائق باللغة العربية بصيغتي{' '}
          <span className="bidi-ltr">Excel</span> و{' '}
          <span className="bidi-ltr">PDF</span> وفق معايير الجودة والاعتماد.
        </p>
      </div>

      <section className="qms-card space-y-5 p-4 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-navy-tint text-navy">
              <FileBarChart2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-navy-dark">
                معايير تصفية التقرير
              </h2>
              <p className="text-xs text-[#475569]">
                {isCenterAdmin
                  ? 'يمكنك التصدير على مستوى الجامعة أو كلية أو برنامج محدد.'
                  : `النطاق مقيد تلقائياً بوثائق ${user?.faculty?.nameAr ?? 'كليتك'} وبرامجها المعتمدة.`}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>إعادة ضبط المرشحات</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="report-level"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              مستوى التقرير
            </label>
            <Select
              id="report-level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            >
              <option value="ALL">كافة المستويات المصرح بها</option>
              {isCenterAdmin ? (
                <option value="UNIVERSITY">مستوى الجامعة</option>
              ) : null}
              <option value="FACULTY">مستوى الكلية</option>
              <option value="PROGRAM">مستوى البرنامج الأكاديمي</option>
            </Select>
          </div>

          <div>
            <label
              htmlFor="report-faculty"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              الكلية
            </label>
            {isCenterAdmin ? (
              <Select
                id="report-faculty"
                value={facultyId}
                onChange={(e) => {
                  setFacultyId(e.target.value);
                  setProgramId('ALL');
                }}
              >
                <option value="ALL">جميع الكليات</option>
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nameAr}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                id="report-faculty"
                value={user?.faculty?.nameAr ?? 'الكلية المرتبطة'}
                disabled
                readOnly
              />
            )}
          </div>

          <div>
            <label
              htmlFor="report-program"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              البرنامج الأكاديمي
            </label>
            <Select
              id="report-program"
              value={programId}
              onChange={(e) => setProgramId(e.target.value)}
            >
              <option value="ALL">جميع البرامج</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nameAr}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="report-event"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              الحدث المطلوب
            </label>
            <Select
              id="report-event"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            >
              <option value="ALL">جميع الأحداث</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.titleAr}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="report-category"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              تصنيف الوثيقة
            </label>
            <Select
              id="report-category"
              value={documentCategoryAr}
              onChange={(e) => setDocumentCategoryAr(e.target.value)}
            >
              <option value="ALL">جميع التصنيفات</option>
              {DOCUMENT_CATEGORY_PRESETS_AR.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="report-status"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              حالة التسليم
            </label>
            <Select
              id="report-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="ALL">جميع الحالات</option>
              {SUBMISSION_STATUS_VALUES.map((st) => (
                <option key={st} value={st}>
                  {SUBMISSION_STATUS_LABELS_AR[st]}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor="report-priority"
              className="mb-1.5 block text-sm font-semibold text-navy-dark"
            >
              الأولوية
            </label>
            <Select
              id="report-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
            >
              <option value="ALL">جميع الأولويات</option>
              {EVENT_PRIORITY_VALUES.map((pr) => (
                <option key={pr} value={pr}>
                  {EVENT_PRIORITY_LABELS_AR[pr]}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="report-from-date"
                className="mb-1.5 block text-sm font-semibold text-navy-dark"
              >
                من تاريخ
              </label>
              <Input
                id="report-from-date"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div>
              <label
                htmlFor="report-to-date"
                className="mb-1.5 block text-sm font-semibold text-navy-dark"
              >
                إلى تاريخ
              </label>
              <Input
                id="report-to-date"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>
        </div>

        {exportErrorAr ? (
          <div
            role="alert"
            className="rounded-[10px] border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-sm font-medium text-[#7f1d1d]"
          >
            {exportErrorAr}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 border-t border-[#e2e8f0] pt-4 sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('excel')}
          >
            <FileSpreadsheet className="h-4 w-4 text-[#14532d]" aria-hidden="true" />
            <span>
              {exportingFormat === 'excel'
                ? 'جاري تجهيز ملف Excel...'
                : 'تصدير Excel (.xlsx)'}
            </span>
          </Button>

          <Button
            type="button"
            variant="primary"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('pdf')}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>
              {exportingFormat === 'pdf'
                ? 'جاري توليد تقرير PDF...'
                : 'تصدير PDF الرسمي'}
            </span>
          </Button>
        </div>
      </section>
    </div>
  );
}
