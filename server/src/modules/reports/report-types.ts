import type {
  AuditLogDto,
  DashboardSummaryCountsDto,
  EventPriority,
  SubmissionStatus,
  SubmissionTargetType,
} from '@qms/shared';

export interface SubmissionReportRow {
  submissionId: string;
  eventTitleAr: string;
  documentCategoryAr: string;
  targetType: SubmissionTargetType;
  facultyNameAr: string;
  facultyCode: string;
  programNameAr: string | null;
  priority: EventPriority;
  status: SubmissionStatus;
  isOverdue: boolean;
  isClosed: boolean;
  dueDate: Date;
  currentVersionNumber: number;
  lastUploadedAt: Date | null;
  reviewedAt: Date | null;
  finallyApprovedAt: Date | null;
  assignedReviewerNameAr: string | null;
}

export interface SubmissionReportPayload {
  titleAr: string;
  filterSummaryAr: string;
  generatedByAr: string;
  generatedAt: Date;
  includeReviewerColumn: boolean;
  summary: DashboardSummaryCountsDto;
  rows: SubmissionReportRow[];
}

export interface AuditReportPayload {
  titleAr: string;
  filterSummaryAr: string;
  generatedByAr: string;
  generatedAt: Date;
  rows: AuditLogDto[];
}

export function formatReportDate(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

export function formatReportDateTime(date: Date | string | null | undefined): string {
  if (!date) return '—';
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatReportDate(d)} ${hh}:${mm}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildContentDispositionAttachment(filenameUtf8: string): string {
  const asciiFallback = filenameUtf8.replace(/[^\x20-\x7E]/g, '_');
  const encoded = encodeURIComponent(filenameUtf8);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function normalizeEndOfDay(date: Date): Date {
  const normalized = new Date(date);
  if (
    normalized.getUTCHours() === 0 &&
    normalized.getUTCMinutes() === 0 &&
    normalized.getUTCSeconds() === 0 &&
    normalized.getUTCMilliseconds() === 0
  ) {
    normalized.setUTCHours(23, 59, 59, 999);
  }
  return normalized;
}
