import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import {
  USER_ROLES,
  type SubmissionDto,
  type UserDto,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { Button } from '@/components/ui/button';
import { Select, Textarea } from '@/components/ui/form-fields';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError, apiRequest } from '@/lib/api-client';

export interface AssignReviewerModalProps {
  submission: SubmissionDto | null;
  onClose: () => void;
  onConfirm: (params: {
    submissionId: string;
    reviewerId: string;
    noteAr: string | null;
  }) => Promise<void>;
}

function AssignReviewerForm({
  submission,
  onClose,
  onConfirm,
}: {
  submission: SubmissionDto;
  onClose: () => void;
  onConfirm: AssignReviewerModalProps['onConfirm'];
}) {
  const [selectedReviewerId, setSelectedReviewerId] = useState<string | null>(
    null,
  );
  const [noteAr, setNoteAr] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reviewersQuery = useQuery({
    queryKey: ['users', 'active-reviewers'],
    queryFn: async () => {
      const res = await apiRequest<UserDto[]>(
        `/users?role=${USER_ROLES.REVIEWER}&isActive=true&limit=100`,
      );
      return res.data;
    },
  });

  const activeReviewers = useMemo(
    () => reviewersQuery.data ?? [],
    [reviewersQuery.data],
  );

  // Pre-select current active assigned reviewer or active previousReviewerId (FR-028)
  const defaultReviewerId = useMemo(() => {
    const activeIds = new Set(activeReviewers.map((rev) => rev.id));
    if (
      submission.assignedReviewerId &&
      activeIds.has(submission.assignedReviewerId)
    ) {
      return submission.assignedReviewerId;
    }
    if (
      submission.previousReviewerId &&
      submission.previousReviewer?.isActive &&
      activeIds.has(submission.previousReviewerId)
    ) {
      return submission.previousReviewerId;
    }
    return activeReviewers[0]?.id ?? '';
  }, [activeReviewers, submission]);

  const effectiveReviewerId = selectedReviewerId ?? defaultReviewerId;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!effectiveReviewerId) {
      setErrorAr('يرجى اختيار المراجع المختص.');
      return;
    }

    const trimmedNote = noteAr.trim();
    if (trimmedNote.length === 1) {
      setErrorAr('الملاحظة التوضيحية يجب أن لا تقل عن حرفين أو تُترك فارغة.');
      return;
    }

    setErrorAr(null);
    setSubmitting(true);
    try {
      await onConfirm({
        submissionId: submission.id,
        reviewerId: effectiveReviewerId,
        noteAr: trimmedNote || null,
      });
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر توجيه التسليم إلى المراجع، حاول مرة أخرى.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {submission.previousReviewer && !submission.previousReviewer.isActive ? (
        <div className="flex items-start gap-2 rounded-[10px] border border-[#fda4af] bg-[#ffe4e6] px-3.5 py-2.5 text-xs font-semibold text-[#881337]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            المراجع السابق ({submission.previousReviewer.fullNameAr}) غير نشط
            حالياً؛ يرجى اختيار مراجع بديل نشط.
          </span>
        </div>
      ) : submission.previousReviewer?.isActive &&
        !submission.assignedReviewerId ? (
        <div className="rounded-[10px] border border-[#e6c65c] bg-[#fcf6e3] px-3.5 py-2.5 text-xs font-semibold text-[#78350f]">
          تم تحديد المراجع السابق ({submission.previousReviewer.fullNameAr})
          افتراضياً لتسهيل استكمال مراجعة الإصدار المعدل.
        </div>
      ) : null}

      <div>
        <label
          htmlFor="assign-reviewer-select"
          className="mb-1.5 block text-sm font-semibold text-navy-dark"
        >
          المراجع المختص <span className="text-[#b91c1c]">*</span>
        </label>
        <Select
          id="assign-reviewer-select"
          value={effectiveReviewerId}
          onChange={(e) => setSelectedReviewerId(e.target.value)}
          disabled={reviewersQuery.isLoading || submitting}
        >
          {activeReviewers.length === 0 ? (
            <option value="">لا يوجد مراجعون نشطون حالياً</option>
          ) : (
            activeReviewers.map((rev) => (
              <option key={rev.id} value={rev.id}>
                {rev.fullNameAr} ({rev.email})
              </option>
            ))
          )}
        </Select>
        {effectiveReviewerId ? (
          <p className="mt-1 text-xs text-[#64748b]">
            البريد الإلكتروني:{' '}
            <BidiText>
              {activeReviewers.find((r) => r.id === effectiveReviewerId)?.email ??
                ''}
            </BidiText>
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor="assign-reviewer-note"
          className="mb-1.5 block text-sm font-semibold text-navy-dark"
        >
          ملاحظة التوجيه (اختياري)
        </label>
        <Textarea
          id="assign-reviewer-note"
          value={noteAr}
          onChange={(e) => setNoteAr(e.target.value)}
          placeholder="تعليمات إضافية للمراجع أو نقاط التركيز..."
          rows={3}
          disabled={submitting}
        />
      </div>

      {errorAr ? (
        <div
          role="alert"
          className="rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
        >
          {errorAr}
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 border-t border-[#e2e8f0] pt-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={submitting}
        >
          إلغاء
        </Button>
        <Button
          type="submit"
          disabled={submitting || activeReviewers.length === 0}
        >
          {submitting ? 'جاري التوجيه...' : 'تأكيد التوجيه للمراجعة'}
        </Button>
      </div>
    </form>
  );
}

export function AssignReviewerModal({
  submission,
  onClose,
  onConfirm,
}: AssignReviewerModalProps) {
  if (!submission) return null;

  return (
    <ModalSheet
      open
      onClose={onClose}
      titleAr="توجيه التسليم إلى مراجع"
      descriptionAr={`${submission.event.titleAr} — ${submission.programNameAr ?? submission.facultyNameAr}`}
    >
      <AssignReviewerForm
        key={submission.id}
        submission={submission}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    </ModalSheet>
  );
}
