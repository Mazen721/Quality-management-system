import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FolderCheck } from 'lucide-react';
import type { SubmissionDto } from '@qms/shared';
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          status={item.status}
                          isOverdue={item.isOverdue}
                        />
                        {item.isOverdue ? <StatusBadge overdueOnly /> : null}
                      </div>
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

                    <td className="px-4 py-3.5 tabular-nums text-xs text-[#475569]">
                      {formatArabicDateTime(item.event.dueDate)}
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
                  <StatusBadge
                    status={item.status}
                    isOverdue={item.isOverdue}
                  />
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
                    {item.isOverdue ? <StatusBadge overdueOnly /> : null}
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
                    <span className="tabular-nums font-medium text-navy-dark">
                      {formatArabicDateTime(item.event.dueDate)}
                    </span>
                  </div>
                </div>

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
