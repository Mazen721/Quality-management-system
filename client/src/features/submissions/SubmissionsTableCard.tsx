import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FolderCheck } from 'lucide-react';
import {
  SUBMISSION_STATUS_LABELS_AR,
  type SubmissionDto,
  type SubmissionStatus,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { EmptyStateCard } from '@/components/shared/EmptyStateCard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { EventPriorityBadge } from '@/features/events/EventBadges';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError } from '@/lib/api-client';
import {
  InactiveReviewerAlertBadge,
  SubmissionTargetBadge,
} from './SubmissionScopeBadge';

export interface SubmissionsTableCardProps {
  submissions: readonly SubmissionDto[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  emptyTitleAr: string;
  emptyDescriptionAr: string;
  showFacultyColumn?: boolean;
  showReviewerColumn?: boolean;
  actionLabelAr?: string;
  renderExtraActions?: (submission: SubmissionDto) => ReactNode;
  filtersBar: ReactNode;
}


const STATUS_DOT_COLORS: Record<string, string> = {
  REQUIRED: '#94a3b8',
  UPLOADED_READY: '#c9a227',
  UNDER_REVIEW: '#2563eb',
  REVIEWED: '#16a34a',
  FINALLY_APPROVED: '#122f4a',
  NEEDS_MODIFICATION: '#ea580c',
  REJECTED: '#dc2626',
  CANCELLED: '#cbd5e1',
};

const STATUS_WORD_OVERRIDES_AR: Record<string, string> = {
  REVIEWED: 'مقبول من المراجع',
};

function nextStepAr(item: SubmissionDto, isCenterView: boolean): string {
  switch (item.status) {
    case 'REQUIRED':
      return 'مستني الكلية ترفع الملف';
    case 'UPLOADED_READY':
      return isCenterView
        ? 'عندك انت: وجّهه لمراجع عشان تبدأ مراجعته'
        : 'اترفع وخلص من عندك — مستني المركز يوجّهه لمراجع';
    case 'UNDER_REVIEW':
      return item.assignedReviewer
        ? `عند المراجع (${item.assignedReviewer.fullNameAr}) — مستني يخلص`
        : 'عند المراجع — مستني يخلص';
    case 'REVIEWED':
      return isCenterView
        ? 'المراجع قبله — مستني اعتمادك الأخير'
        : 'المراجع قبله — مستني اعتماد المركز الأخير';
    case 'NEEDS_MODIFICATION':
      return isCenterView
        ? 'راجع للكلية عشان تعدّله وترفع نسخة جديدة'
        : 'محتاج تعديل منك: عدّل وارفع نسخة جديدة';
    case 'REJECTED':
      return 'اترفض — افتح التفاصيل عشان تشوف السبب';
    case 'FINALLY_APPROVED':
      return 'خلص رحلته كلها واتقفل';
    case 'CANCELLED':
      return 'اتلغى ومش مطلوب خلاص';
    default:
      return '';
  }
}

function daysWordAr(n: number): string {
  if (n === 1) return 'يوم';
  if (n === 2) return 'يومين';
  if (n >= 3 && n <= 10) return 'أيام';
  return 'يوم';
}

function dueLabelAr(dueDate: string, isOverdue: boolean): string {
  const now = new Date();
  const due = new Date(dueDate);
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(due) - startOfDay(now)) / 86400000);
  if (isOverdue || diffDays < 0) {
    const n = Math.abs(diffDays);
    return n === 0 ? 'متأخر من النهارده' : `متأخر بـ ${n} ${daysWordAr(n)}`;
  }
  if (diffDays === 0) return 'النهارده آخر معاد';
  if (diffDays === 1) return 'بكرة آخر معاد';
  return `باقي ${diffDays} ${daysWordAr(diffDays)}`;
}

export function StatusDotWord({ status }: { status: SubmissionStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-bold text-navy-dark">
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: STATUS_DOT_COLORS[status] ?? '#94a3b8' }}
      />
      {STATUS_WORD_OVERRIDES_AR[status] ??
        SUBMISSION_STATUS_LABELS_AR[status]}
    </span>
  );
}

export function SubmissionsTableCard({
  submissions,
  isLoading,
  isError,
  error,
  onRetry,
  emptyTitleAr,
  emptyDescriptionAr,
  showFacultyColumn = false,
  showReviewerColumn = false,
  actionLabelAr = 'التفاصيل',
  renderExtraActions,
  filtersBar,
}: SubmissionsTableCardProps) {
  return (
    <div className="qms-card overflow-hidden">
      <div className="border-b border-[#e2e8f0] p-4">{filtersBar}</div>

      {isLoading ? (
        <div className="p-4">
          <LoadingSkeleton variant="rows" count={4} />
        </div>
      ) : isError ? (
        <div className="p-4">
          <EmptyStateCard
            icon={FolderCheck}
            titleAr="تعذر تحميل قائمة التسليمات"
            descriptionAr={
              error instanceof ApiClientError
                ? error.messageAr
                : 'حدث خطأ أثناء الاتصال بالخادم.'
            }
            actionLabelAr="إعادة المحاولة"
            onAction={onRetry}
          />
        </div>
      ) : submissions.length === 0 ? (
        <div className="p-4">
          <EmptyStateCard
            icon={FolderCheck}
            titleAr={emptyTitleAr}
            descriptionAr={emptyDescriptionAr}
          />
        </div>
      ) : (
        <>
          <div className="hidden md:block">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="border-b-2 border-[#e2e8f0] bg-surface-muted text-[0.8125rem] font-bold text-navy-dark">
                  <th className="px-4 py-3 text-start">الحدث والوثيقة</th>
                  <th className="px-4 py-3 text-start">الجهة المستهدفة</th>
                  {showFacultyColumn ? (
                    <th className="px-4 py-3 text-start">الكلية</th>
                  ) : null}
                  {showReviewerColumn ? (
                    <th className="px-4 py-3 text-start">المراجع</th>
                  ) : null}
                  <th className="px-4 py-3 text-start">الحالة والإصدار</th>
                  <th className="px-4 py-3 text-start">الاستحقاق</th>
                  <th className="px-4 py-3 text-end">الإجراءات</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-[#e2e8f0] text-sm transition-colors hover:bg-canvas"
                  >
                    <td className="px-4 py-3.5">
                      <Link
                        to={`/submissions/${item.id}`}
                        className="font-semibold text-navy hover:underline"
                      >
                        {item.event.titleAr}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#64748b]">
                        <span>{item.event.documentCategoryAr}</span>
                        <EventPriorityBadge priority={item.event.priority} />
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <SubmissionTargetBadge
                        targetType={item.targetType}
                        programNameAr={item.programNameAr}
                      />
                    </td>

                    {showFacultyColumn ? (
                      <td className="px-4 py-3.5 text-[#334155]">
                        <div className="font-semibold text-navy-dark">
                          {item.facultyNameAr}
                        </div>
                        <div className="text-xs text-[#64748b]">
                          <BidiText>{item.facultyCode}</BidiText>
                        </div>
                      </td>
                    ) : null}

                    {showReviewerColumn ? (
                      <td className="px-4 py-3.5 text-[#334155]">
                        {item.requiresReviewerReassignment ? (
                          <InactiveReviewerAlertBadge />
                        ) : item.assignedReviewer ? (
                          <span className="font-medium text-navy-dark">
                            {item.assignedReviewer.fullNameAr}
                          </span>
                        ) : (
                          <span className="text-xs text-[#64748b]">
                            غير مسند بعد
                          </span>
                        )}
                      </td>
                    ) : null}

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusDotWord status={item.status} />
                        {item.isOverdue ? (
                          <span className="text-xs font-bold text-[#be123c]">
                            متأخر
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 max-w-[240px] text-xs leading-relaxed text-[#475569]">
                        {nextStepAr(item, showReviewerColumn)}
                      </p>
                      <div className="mt-1 text-xs tabular-nums text-[#64748b]">
                        الإصدار:{' '}
                        {item.currentVersionNumber > 0 ? (
                          <BidiText className="font-bold text-navy">
                            {`v${item.currentVersionNumber}`}
                          </BidiText>
                        ) : (
                          'لم يُرفع بعد'
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div
                        className={`text-[0.8125rem] font-bold ${
                          item.isOverdue
                            ? 'text-[#be123c]'
                            : 'text-navy-dark'
                        }`}
                      >
                        {dueLabelAr(item.event.dueDate, item.isOverdue)}
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs text-[#64748b]">
                        {formatArabicDateTime(item.event.dueDate)}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-end">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {renderExtraActions?.(item)}
                        <Button asChild variant="secondary" size="sm">
                          <Link to={`/submissions/${item.id}`}>
                            {actionLabelAr}
                          </Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 p-3 md:hidden">
            {submissions.map((item) => (
              <article
                key={item.id}
                className="space-y-2.5 rounded-[12px] border border-[#e2e8f0] bg-white p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SubmissionTargetBadge
                    targetType={item.targetType}
                    programNameAr={item.programNameAr}
                  />
                  <StatusDotWord status={item.status} />
                </div>

                <div>
                  <Link
                    to={`/submissions/${item.id}`}
                    className="line-clamp-2 text-[0.9375rem] font-bold text-navy-dark hover:underline"
                  >
                    {item.event.titleAr}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#64748b]">
                    <span>{item.event.documentCategoryAr}</span>
                    {showFacultyColumn ? (
                      <span>• {item.facultyNameAr}</span>
                    ) : null}
                    <EventPriorityBadge priority={item.event.priority} />
                  </div>
                </div>

                {showReviewerColumn && item.requiresReviewerReassignment ? (
                  <div>
                    <InactiveReviewerAlertBadge />
                  </div>
                ) : null}

                {showReviewerColumn && !item.requiresReviewerReassignment ? (
                  <div className="text-xs text-[#475569]">
                    <span className="text-[#64748b]">المراجع: </span>
                    {item.assignedReviewer ? (
                      <span className="font-semibold text-navy-dark">
                        {item.assignedReviewer.fullNameAr}
                      </span>
                    ) : (
                      'غير مسند بعد'
                    )}
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-2 text-xs text-[#475569]">
                  <div>
                    <span className="block text-[#64748b]">الإصدار</span>
                    <span className="font-bold tabular-nums text-navy-dark">
                      {item.currentVersionNumber > 0 ? (
                        <BidiText>{`v${item.currentVersionNumber}`}</BidiText>
                      ) : (
                        'لا يوجد'
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[#64748b]">الاستحقاق</span>
                    <span
                      className={`font-bold ${
                        item.isOverdue ? 'text-[#be123c]' : 'text-navy-dark'
                      }`}
                    >
                      {dueLabelAr(item.event.dueDate, item.isOverdue)}
                    </span>
                    <span className="tabular-nums block text-[0.6875rem] text-[#64748b]">
                      {formatArabicDateTime(item.event.dueDate)}
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#475569]">
                  {nextStepAr(item, showReviewerColumn)}
                </p>

                <div className="flex flex-wrap gap-2 border-t border-[#f1f5f9] pt-2.5">
                  {renderExtraActions?.(item)}
                  <Button
                    asChild
                    variant="primary"
                    size="sm"
                    className="min-w-[120px] flex-1"
                  >
                    <Link to={`/submissions/${item.id}`}>{actionLabelAr}</Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
