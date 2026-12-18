import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Eye,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  POLYMORPHIC_ENTITY_LABELS_AR,
  POLYMORPHIC_ENTITY_TYPE_VALUES,
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_LABELS_AR,
  USER_ROLE_VALUES,
  type AuditLogDto,
  type UserRole,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input, Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError, apiFetchBlob, apiRequest } from '@/lib/api-client';
import { triggerBlobDownload } from '@/lib/download';
import { useDebouncedValue } from '@/lib/useDebouncedValue';

interface AuditFilterValues {
  actorSearch: string;
  actorRole: string;
  actorJobTitleAr: string;
  entityType: string;
  actionFilter: string;
  fromDate: string;
  toDate: string;
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [actorSearch, setActorSearch] = useState('');
  const [actorRole, setActorRole] = useState('ALL');
  const [actorJobTitleAr, setActorJobTitleAr] = useState('ALL');
  const [entityType, setEntityType] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLogDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailErrorAr, setDetailErrorAr] = useState<string | null>(null);

  // The list response omits before/after snapshots (heavy); fetch the
  // full entry on open so the detail view actually shows them.
  async function openLogDetail(entry: AuditLogDto): Promise<void> {
    setSelectedLog(entry);
    setDetailErrorAr(null);
    setDetailLoading(true);
    try {
      const res = await apiRequest<AuditLogDto>(`/audit-logs/${entry.id}`);
      setSelectedLog(res.data);
    } catch (err) {
      setDetailErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحميل تفاصيل القيد، يرجى المحاولة مرة أخرى.',
      );
    } finally {
      setDetailLoading(false);
    }
  }
  const [exportingFormat, setExportingFormat] = useState<
    'excel' | 'pdf' | null
  >(null);
  const [exportErrorAr, setExportErrorAr] = useState<string | null>(null);

  const debouncedActorSearch = useDebouncedValue(actorSearch);
  const debouncedActorRole = useDebouncedValue(actorRole);
  const debouncedActorJobTitleAr = useDebouncedValue(actorJobTitleAr);
  const debouncedEntityType = useDebouncedValue(entityType);
  const debouncedActionFilter = useDebouncedValue(actionFilter);
  const debouncedFromDate = useDebouncedValue(fromDate);
  const debouncedToDate = useDebouncedValue(toDate);

  function buildFilterParams(
    includePagination: boolean,
    filters: AuditFilterValues = {
      actorSearch,
      actorRole,
      actorJobTitleAr,
      entityType,
      actionFilter,
      fromDate,
      toDate,
    },
  ): string {
    const params = new URLSearchParams();
    if (includePagination) {
      params.set('page', String(page));
      params.set('limit', '20');
    }
    if (filters.actorSearch.trim()) {
      params.set('actorSearch', filters.actorSearch.trim());
    }
    if (filters.actorRole !== 'ALL') params.set('actorRole', filters.actorRole);
    if (filters.actorJobTitleAr !== 'ALL') {
      params.set('actorJobTitleAr', filters.actorJobTitleAr);
    }
    if (filters.entityType !== 'ALL') {
      params.set('entityType', filters.entityType);
    }
    if (filters.actionFilter.trim()) {
      params.set('action', filters.actionFilter.trim());
    }
    if (filters.fromDate) params.set('fromDate', filters.fromDate);
    if (filters.toDate) params.set('toDate', filters.toDate);
    return params.toString();
  }

  const auditQuery = useQuery({
    queryKey: [
      'audit-logs',
      page,
      debouncedActorSearch,
      debouncedActorRole,
      debouncedActorJobTitleAr,
      debouncedEntityType,
      debouncedActionFilter,
      debouncedFromDate,
      debouncedToDate,
    ],
    queryFn: async () => {
      const qs = buildFilterParams(true, {
        actorSearch: debouncedActorSearch,
        actorRole: debouncedActorRole,
        actorJobTitleAr: debouncedActorJobTitleAr,
        entityType: debouncedEntityType,
        actionFilter: debouncedActionFilter,
        fromDate: debouncedFromDate,
        toDate: debouncedToDate,
      });
      return apiRequest<AuditLogDto[]>(`/audit-logs?${qs}`);
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  async function handleExport(format: 'excel' | 'pdf'): Promise<void> {
    setExportErrorAr(null);
    setExportingFormat(format);
    try {
      const qs = buildFilterParams(false);
      const suffix = qs ? `?${qs}` : '';
      const blob = await apiFetchBlob(`/audit-logs/export/${format}${suffix}`);
      const extension = format === 'excel' ? 'xlsx' : 'pdf';
      triggerBlobDownload(blob, `سجل_التدقيق_المؤسسي.${extension}`);
    } catch (err) {
      setExportErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تصدير سجل التدقيق، يرجى المحاولة مرة أخرى.',
      );
    } finally {
      setExportingFormat(null);
    }
  }

  function handleReset(): void {
    setPage(1);
    setActorSearch('');
    setActorRole('ALL');
    setActorJobTitleAr('ALL');
    setEntityType('ALL');
    setActionFilter('');
    setFromDate('');
    setToDate('');
    setExportErrorAr(null);
  }

  const logs = auditQuery.data?.data ?? [];
  const meta = auditQuery.data?.meta;

  function formatRoleLabel(role: AuditLogDto['actorRole']): string {
    if (role === 'ANONYMOUS') return 'مستخدم غير مسجل';
    return USER_ROLE_LABELS_AR[role as UserRole] ?? role;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy-dark lg:text-2xl">
            سجل التدقيق المؤسسي
          </h1>
          <p className="mt-0.5 text-sm text-[#475569]">
            سجل توثيقي غير قابل للتعديل أو الحذف لكافة العمليات الحساسة عبر
            المنصة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('excel')}
          >
            <FileSpreadsheet className="h-4 w-4 text-[#14532d]" aria-hidden="true" />
            <span>
              {exportingFormat === 'excel' ? 'جاري التصدير...' : 'تصدير Excel'}
            </span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={exportingFormat !== null}
            onClick={() => void handleExport('pdf')}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>
              {exportingFormat === 'pdf' ? 'جاري التصدير...' : 'تصدير PDF'}
            </span>
          </Button>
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

      <section className="qms-card overflow-hidden">
        <div className="space-y-3 border-b border-[#e2e8f0] p-4">
          <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]"
                aria-hidden="true"
              />
              <Input
                value={actorSearch}
                onChange={(e) => {
                  setActorSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="بحث باسم المنفذ أو البريد..."
                className="ps-9"
              />
            </div>

            <Select
              value={actorRole}
              onChange={(e) => {
                setActorRole(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">جميع الأدوار</option>
              {USER_ROLE_VALUES.map((role) => (
                <option key={role} value={role}>
                  {USER_ROLE_LABELS_AR[role]}
                </option>
              ))}
              <option value="ANONYMOUS">مستخدم غير مسجل</option>
            </Select>

            <Select
              value={actorJobTitleAr}
              onChange={(e) => {
                setActorJobTitleAr(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">جميع المسميات الوظيفية</option>
              {USER_JOB_TITLE_AR_VALUES.map((title) => (
                <option key={title} value={title}>
                  {title}
                </option>
              ))}
            </Select>

            <Select
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
            >
              <option value="ALL">جميع الكيانات</option>
              {POLYMORPHIC_ENTITY_TYPE_VALUES.map((et) => (
                <option key={et} value={et}>
                  {POLYMORPHIC_ENTITY_LABELS_AR[et]}
                </option>
              ))}
            </Select>

            <Input
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              placeholder="رمز الإجراء (مثل: EVENT_CREATED)"
            />

            <div>
              <Label htmlFor="audit-from-date">من تاريخ</Label>
              <Input
                id="audit-from-date"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <Label htmlFor="audit-to-date">إلى تاريخ</Label>
              <Input
                id="audit-to-date"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <Button
              type="button"
              variant="secondary"
              onClick={handleReset}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>إعادة ضبط</span>
            </Button>
          </div>
        </div>

        {auditQuery.isLoading ? (
          <div className="p-4">
            <LoadingSkeleton variant="rows" count={5} />
          </div>
        ) : auditQuery.isError ? (
          <div className="p-4">
            <EmptyStateCard
              icon={ShieldCheck}
              titleAr="تعذر تحميل سجل التدقيق"
              descriptionAr={
                auditQuery.error instanceof ApiClientError
                  ? auditQuery.error.messageAr
                  : 'حدث خطأ أثناء الاتصال بالخادم.'
              }
              actionLabelAr="إعادة المحاولة"
              onAction={() => void auditQuery.refetch()}
            />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-4">
            <EmptyStateCard
              icon={ShieldCheck}
              titleAr="لا توجد قيود تدقيق مطابقة"
              descriptionAr="جرّب توسيع نطاق البحث أو إعادة ضبط المرشحات."
            />
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                    <th className="px-4 py-3 text-start">التوقيت</th>
                    <th className="px-4 py-3 text-start">المنفذ</th>
                    <th className="px-4 py-3 text-start">الإجراء</th>
                    <th className="px-4 py-3 text-start">الملخص التوثيقي</th>
                    <th className="px-4 py-3 text-start">الكيان</th>
                    <th className="px-4 py-3 text-end">الفروقات</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((entry) => (
                    <tr
                      key={entry.id}
                      className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                    >
                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-xs text-[#475569]">
                        {formatArabicDateTime(entry.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-navy-dark">
                          {entry.actorNameAr}
                        </div>
                        <div className="text-xs text-[#475569]">
                          {entry.actorJobTitleAr}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <BidiText className="rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                          {entry.action}
                        </BidiText>
                      </td>
                      <td className="px-4 py-3 text-xs text-navy-dark">
                        {entry.summaryAr}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#475569]">
                        <div>
                          {POLYMORPHIC_ENTITY_LABELS_AR[entry.entityType] ??
                            entry.entityType}
                        </div>
                        <BidiText truncate className="max-w-[130px] text-[0.6875rem]">
                          {entry.entityId}
                        </BidiText>
                      </td>
                      <td className="px-4 py-3 text-end">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => void openLogDetail(entry)}
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          <span>عرض</span>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 p-3 md:hidden">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <BidiText className="rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                      {entry.action}
                    </BidiText>
                    <span className="tabular-nums text-xs text-[#64748b]">
                      {formatArabicDateTime(entry.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-bold text-navy-dark">
                    {entry.summaryAr}
                  </p>
                  <p className="mt-1 text-xs text-[#475569]">
                    {entry.actorNameAr} — {entry.actorJobTitleAr}
                  </p>
                  <div className="mt-3 border-t border-[#f1f5f9] pt-2.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => void openLogDetail(entry)}
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      <span>استعراض تفاصيل القيد</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {meta && meta.totalPages > 1 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] bg-white px-4 py-3 text-xs text-[#475569]">
                <span className="tabular-nums">
                  صفحة {meta.page} من {meta.totalPages} (إجمالي {meta.total}{' '}
                  قيد)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    السابق
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={page >= meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    التالي
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      <ModalSheet
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        titleAr="تفاصيل قيد سجل التدقيق"
        descriptionAr={selectedLog?.summaryAr}
        maxWidthClassName="md:max-w-[720px]"
      >
        {selectedLog ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-1 gap-3 rounded-[10px] border border-[#e2e8f0] bg-surface-muted p-3.5 sm:grid-cols-2">
              <div>
                <p className="text-xs text-[#64748b]">المنفذ</p>
                <p className="font-bold text-navy-dark">
                  {selectedLog.actorNameAr}
                </p>
                <p className="text-xs text-[#475569]">
                  {formatRoleLabel(selectedLog.actorRole)} —{' '}
                  {selectedLog.actorJobTitleAr}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748b]">التوقيت وعنوان الشبكة</p>
                <p className="tabular-nums font-semibold text-navy-dark">
                  {formatArabicDateTime(selectedLog.createdAt)}
                </p>
                <p className="text-xs text-[#475569]">
                  <BidiText>{selectedLog.ipAddress}</BidiText>
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64748b]">رمز الإجراء</p>
                <BidiText className="mt-0.5 rounded bg-navy-tint px-2 py-0.5 text-xs font-bold text-navy">
                  {selectedLog.action}
                </BidiText>
              </div>
              <div>
                <p className="text-xs text-[#64748b]">الكيان المستهدف</p>
                <p className="font-semibold text-navy-dark">
                  {POLYMORPHIC_ENTITY_LABELS_AR[selectedLog.entityType] ??
                    selectedLog.entityType}
                </p>
                <BidiText className="text-xs text-[#475569]">
                  {selectedLog.entityId}
                </BidiText>
              </div>
            </div>

            {detailErrorAr ? (
              <div
                role="alert"
                className="rounded-[10px] border border-[#fca5a5] bg-[#fef2f2] px-4 py-3 text-sm font-bold text-[#7f1d1d]"
              >
                {detailErrorAr}
              </div>
            ) : null}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-[10px] border border-[#e2e8f0] p-3">
                <h3 className="mb-2 text-xs font-bold text-[#7f1d1d]">
                  الحالة قبل التنفيذ
                </h3>
                <pre className="bidi-ltr max-h-60 overflow-auto rounded bg-surface-muted p-2.5 text-xs text-navy-dark">
                  {detailLoading
                    ? 'جاري تحميل التفاصيل…'
                    : selectedLog.beforeState
                      ? JSON.stringify(selectedLog.beforeState, null, 2)
                      : 'لا توجد حالة قبلية مسجلة لهذا الإجراء.'}
                </pre>
              </div>
              <div className="rounded-[10px] border border-[#e2e8f0] p-3">
                <h3 className="mb-2 text-xs font-bold text-[#14532d]">
                  الحالة بعد التنفيذ
                </h3>
                <pre className="bidi-ltr max-h-60 overflow-auto rounded bg-surface-muted p-2.5 text-xs text-navy-dark">
                  {detailLoading
                    ? 'جاري تحميل التفاصيل…'
                    : selectedLog.afterState
                      ? JSON.stringify(selectedLog.afterState, null, 2)
                      : 'لا توجد حالة بعدية مسجلة لهذا الإجراء.'}
                </pre>
              </div>
            </div>

            <div className="rounded-[10px] border border-[#e2e8f0] bg-surface-muted p-3 text-xs text-[#475569]">
              <span className="font-semibold text-navy-dark">
                معلومات المتصفح والجهاز:{' '}
              </span>
              <BidiText className="break-all">{selectedLog.userAgent}</BidiText>
            </div>
          </div>
        ) : null}
      </ModalSheet>
    </div>
  );
}
