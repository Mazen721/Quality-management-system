import { Download, Eye, FileText } from 'lucide-react';
import {
  SUBMISSION_STATUSES,
  type DocumentVersionDto,
  type SubmissionStatus,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { Button } from '@/components/ui/button';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { cn } from '@/lib/cn';

export interface VersionListCardProps {
  versions: readonly DocumentVersionDto[];
  currentVersionNumber: number;
  submissionStatus: SubmissionStatus;
  onDownload: (version: DocumentVersionDto) => void;
  onPreview: (version: DocumentVersionDto) => void;
  downloadingVersion?: number | null;
}

function formatByteSizeAr(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} بايت`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} ميجابايت`;
}

function formatRevisionCountAr(count: number): string {
  if (count === 0) return 'لا توجد إصدارات';
  if (count === 1) return 'إصدار واحد';
  if (count === 2) return 'إصداران';
  if (count <= 10) return `${count} إصدارات`;
  return `${count} إصداراً`;
}

export function VersionListCard({
  versions,
  currentVersionNumber,
  submissionStatus,
  onDownload,
  onPreview,
  downloadingVersion = null,
}: VersionListCardProps) {
  const isFinallyApproved =
    submissionStatus === SUBMISSION_STATUSES.FINALLY_APPROVED;

  return (
    <section className="qms-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-3.5">
        <h2 className="text-base font-bold text-navy-dark">سجل الإصدارات</h2>
        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-bold tabular-nums text-navy">
          {formatRevisionCountAr(versions.length)}
        </span>
      </div>

      {versions.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-navy-tint text-navy">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-bold text-navy-dark">
            لم يتم رفع أي إصدارات بعد
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            بمجرد رفع الإصدار الأول من وحدة الجودة بالكلية سيظهر هنا برقم{' '}
            <BidiText className="font-semibold">v1</BidiText>.
          </p>
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {versions.map((version) => {
            const isCurrent = version.versionNumber === currentVersionNumber;
            const isBusy = downloadingVersion === version.versionNumber;

            return (
              <article
                key={version.id}
                className={cn(
                  'rounded-[10px] p-3.5 md:px-4',
                  isCurrent
                    ? 'border border-[#e6c65c] border-s-4 border-s-gold bg-[#fcf6e3]'
                    : 'border border-[#e2e8f0] bg-white',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-[6px] px-2.5 py-0.5 text-[0.8125rem] font-bold tabular-nums',
                        isCurrent
                          ? 'bg-navy text-white'
                          : 'bg-[#f1f5f9] text-[#334155]',
                      )}
                    >
                      <BidiText>{`v${version.versionNumber}`}</BidiText>
                    </span>

                    <BidiText
                      truncate
                      className="min-w-0 flex-1 text-sm font-bold text-navy-dark"
                    >
                      {version.originalFilename}
                    </BidiText>

                    <span className="rounded-[6px] border border-[#cbd5e1] bg-white px-2 py-0.5 text-[0.6875rem] font-bold text-navy">
                      <BidiText>{version.fileFormat}</BidiText>
                    </span>
                  </div>

                  {isCurrent ? (
                    <span
                      className="status-badge shrink-0"
                      style={
                        isFinallyApproved
                          ? {
                              backgroundColor: '#122f4a',
                              color: '#e6c65c',
                              borderColor: '#122f4a',
                            }
                          : {
                              backgroundColor: '#eaf0f6',
                              color: '#122f4a',
                              borderColor: '#93badc',
                            }
                      }
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: isFinallyApproved
                            ? '#e6c65c'
                            : '#1d4568',
                        }}
                      />
                      <span>
                        {isFinallyApproved
                          ? 'الإصدار الحالي المعتمد'
                          : 'الإصدار الحالي'}
                      </span>
                    </span>
                  ) : null}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
                  <span>
                    رفع بواسطة:{' '}
                    <strong className="text-navy-dark">
                      {version.uploadedBy.fullNameAr}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    {formatArabicDateTime(version.createdAt)}
                  </span>
                  <span className="tabular-nums">
                    {formatByteSizeAr(version.byteSize)}
                  </span>
                </div>

                {version.uploadNoteAr ? (
                  <div className="mt-2.5 rounded-[8px] border border-[#e2e8f0] border-s-[3px] border-s-gold bg-white px-3 py-2 text-sm text-[#334155]">
                    <span className="block text-xs font-bold text-navy">
                      ملخص التعديلات
                    </span>
                    <p className="mt-0.5 whitespace-pre-line">
                      {version.uploadNoteAr}
                    </p>
                  </div>
                ) : null}

                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#e2e8f0]/70 pt-2.5 sm:flex sm:justify-end">
                  {version.fileFormat === 'PDF' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => onPreview(version)}
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      <span>معاينة</span>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant={isCurrent ? 'primary' : 'secondary'}
                    size="sm"
                    disabled={isBusy}
                    onClick={() => onDownload(version)}
                    className={
                      version.fileFormat !== 'PDF' ? 'col-span-2 sm:col-span-1' : ''
                    }
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>تحميل</span>
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
