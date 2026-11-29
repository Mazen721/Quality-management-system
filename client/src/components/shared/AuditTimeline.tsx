import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  MessageSquare,
  Send,
  UserCheck,
} from 'lucide-react';
import {
  SUBMISSION_NOTE_TYPES,
  SUBMISSION_STATUSES,
  type SubmissionNoteDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-fields';
import { formatArabicDateTime } from '@/features/events/event-formatters';
import { ApiClientError } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export interface AuditTimelineProps {
  notes: readonly SubmissionNoteDto[];
  canAddNote: boolean;
  onAddNote: (contentAr: string) => Promise<void>;
  closedNoticeAr?: string | null;
}

type NodeVisualKind = 'latest' | 'approved' | 'alert' | 'standard';

function resolveNodeKind(
  note: SubmissionNoteDto,
  isLatest: boolean,
): NodeVisualKind {
  if (isLatest) {
    return 'latest';
  }
  if (
    note.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED ||
    note.toStatus === SUBMISSION_STATUSES.REVIEWED
  ) {
    return 'approved';
  }
  if (
    note.toStatus === SUBMISSION_STATUSES.NEEDS_MODIFICATION ||
    note.toStatus === SUBMISSION_STATUSES.REJECTED ||
    note.toStatus === SUBMISSION_STATUSES.CANCELLED ||
    note.noteType === SUBMISSION_NOTE_TYPES.ADMIN_RECOVERY
  ) {
    return 'alert';
  }
  return 'standard';
}

function renderNodeIcon(note: SubmissionNoteDto) {
  switch (note.noteType) {
    case SUBMISSION_NOTE_TYPES.UPLOAD_NOTE:
      return <FileUp className="h-4 w-4" aria-hidden="true" />;
    case SUBMISSION_NOTE_TYPES.REVIEWER_ASSIGNMENT:
      return <UserCheck className="h-4 w-4" aria-hidden="true" />;
    case SUBMISSION_NOTE_TYPES.CONVERSATION:
      return <MessageSquare className="h-4 w-4" aria-hidden="true" />;
    default:
      if (
        note.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED ||
        note.toStatus === SUBMISSION_STATUSES.REVIEWED
      ) {
        return <CheckCircle2 className="h-4 w-4" aria-hidden="true" />;
      }
      return <AlertTriangle className="h-4 w-4" aria-hidden="true" />;
  }
}

const NODE_STYLE_MAP: Record<NodeVisualKind, string> = {
  latest: 'bg-navy text-gold-light ring-[3px] ring-gold',
  approved: 'bg-[#dcfce7] border-2 border-[#16a34a] text-[#14532d]',
  alert: 'bg-[#fee2e2] border-2 border-[#dc2626] text-[#7f1d1d]',
  standard: 'bg-white border-2 border-navy-light text-navy',
};

export function AuditTimeline({
  notes,
  canAddNote,
  onAddNote,
  closedNoticeAr = null,
}: AuditTimelineProps) {
  const [contentAr, setContentAr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorAr, setErrorAr] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = contentAr.trim();
    if (trimmed.length < 2) {
      setErrorAr('يرجى كتابة ملاحظة توضيحية لا تقل عن حرفين.');
      return;
    }

    setErrorAr(null);
    setSubmitting(true);
    try {
      await onAddNote(trimmed);
      setContentAr('');
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : err instanceof Error
            ? err.message
            : 'تعذر إرسال الملاحظة، حاول مرة أخرى.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="qms-card overflow-hidden">
      <div className="border-b border-[#e2e8f0] px-4 py-3.5">
        <h2 className="text-base font-bold text-navy-dark">
          سجل الملاحظات والمسار الزمني
        </h2>
      </div>

      <div className="p-4">
        {notes.length === 0 ? (
          <p className="py-4 text-center text-sm text-[#64748b]">
            لا توجد حركات أو ملاحظات مسجلة على هذا التسليم بعد.
          </p>
        ) : (
          <ol className="relative space-y-0">
            {notes.map((note, index) => {
              const isLast = index === notes.length - 1;
              const nodeKind = resolveNodeKind(note, isLast);
              const isAlertNote =
                note.toStatus === SUBMISSION_STATUSES.NEEDS_MODIFICATION ||
                note.toStatus === SUBMISSION_STATUSES.REJECTED ||
                note.toStatus === SUBMISSION_STATUSES.CANCELLED;

              return (
                <li key={note.id} className="relative flex items-start">
                  {!isLast ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-8 bottom-0 start-[15px] w-[2px] bg-[#cbd5e1]"
                    />
                  ) : null}

                  <span
                    className={cn(
                      'relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                      NODE_STYLE_MAP[nodeKind],
                    )}
                  >
                    {renderNodeIcon(note)}
                  </span>

                  <div
                    className={cn(
                      'min-w-0 flex-1 ps-3.5',
                      isLast ? 'pb-1' : 'pb-5',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-navy-dark">
                          {note.eventSummaryAr}
                        </span>
                        {note.linkedVersionNumber ? (
                          <span className="rounded-[6px] bg-[#eaf0f6] px-2 py-0.5 text-xs font-bold tabular-nums text-navy">
                            <BidiText>{`v${note.linkedVersionNumber}`}</BidiText>
                          </span>
                        ) : null}
                      </div>

                      <time className="text-xs tabular-nums text-[#64748b]">
                        {formatArabicDateTime(note.createdAt)}
                      </time>
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-navy">
                        {note.author.fullNameAr}
                      </span>
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[#475569]">
                        {note.author.jobTitleAr}
                      </span>
                    </div>

                    {note.contentAr ? (
                      <div
                        className={cn(
                          'mt-2 rounded-[8px] border border-[#e2e8f0] border-s-[3px] px-3 py-2.5 text-sm text-navy-dark',
                          isAlertNote
                            ? 'border-s-[#dc2626] bg-[#fffafa]'
                            : 'border-s-gold bg-surface-muted',
                        )}
                      >
                        <p className="whitespace-pre-line">{note.contentAr}</p>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {canAddNote ? (
          <form
            onSubmit={handleSubmit}
            className="mt-5 space-y-2.5 border-t border-[#e2e8f0] pt-4"
          >
            <label
              htmlFor="submission-conversation-note"
              className="block text-sm font-semibold text-navy-dark"
            >
              إضافة ملاحظة متابعة ثنائية الاتجاه
            </label>
            <Textarea
              id="submission-conversation-note"
              value={contentAr}
              onChange={(event) => setContentAr(event.target.value)}
              placeholder="اكتب ملاحظتك أو ردك التوضيحي هنا..."
              rows={3}
              disabled={submitting}
            />
            {errorAr ? (
              <p role="alert" className="text-xs font-semibold text-[#b91c1c]">
                {errorAr}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={submitting}>
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{submitting ? 'جاري الإرسال...' : 'إرسال الملاحظة'}</span>
              </Button>
            </div>
          </form>
        ) : closedNoticeAr ? (
          <div className="mt-4 rounded-[10px] border border-[#e2e8f0] bg-surface-muted px-3.5 py-2.5 text-xs font-semibold text-[#475569]">
            {closedNoticeAr}
          </div>
        ) : null}
      </div>
    </section>
  );
}
