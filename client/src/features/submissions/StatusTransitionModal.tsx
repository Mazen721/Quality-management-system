import { useState, type FormEvent } from 'react';
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  type AllowedStatusAction,
  type SubmissionStatus,
} from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-fields';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';

export interface StatusTransitionModalProps {
  action: AllowedStatusAction | null;
  currentStatus: SubmissionStatus;
  onClose: () => void;
  onConfirm: (params: {
    toStatus: SubmissionStatus;
    noteAr: string | null;
  }) => Promise<void>;
}

function StatusTransitionForm({
  action,
  onClose,
  onConfirm,
}: {
  action: AllowedStatusAction;
  onClose: () => void;
  onConfirm: StatusTransitionModalProps['onConfirm'];
}) {
  const [noteAr, setNoteAr] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isFinalApproval = action.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED;
  const isDangerAction =
    action.toStatus === SUBMISSION_STATUSES.REJECTED ||
    action.toStatus === SUBMISSION_STATUSES.CANCELLED;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = noteAr.trim();

    if (action.requiresMandatoryNote && trimmed.length < 2) {
      setErrorAr(
        'إدخال ملاحظة توضيحية باللغة العربية (حرفان على الأقل) إلزامي عند تنفيذ هذا الإجراء.',
      );
      return;
    }
    if (!action.requiresMandatoryNote && trimmed.length === 1) {
      setErrorAr('الملاحظة التوضيحية يجب أن لا تقل عن حرفين أو تُترك فارغة.');
      return;
    }

    setErrorAr(null);
    setSubmitting(true);
    try {
      await onConfirm({
        toStatus: action.toStatus,
        noteAr: trimmed || null,
      });
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحديث حالة التسليم، يرجى المحاولة مرة أخرى.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {isFinalApproval ? (
        <div className="rounded-[10px] border border-[#e6c65c] bg-[#fcf6e3] px-3.5 py-2.5 text-sm font-semibold text-navy-dark">
          سيتم اعتماد الوثيقة نهائياً وإقفال رفع الإصدارات الجديدة عليها من
          الوحدة.
        </div>
      ) : null}

      <div>
        <label
          htmlFor="transition-note-input"
          className="mb-1.5 block text-sm font-semibold text-navy-dark"
        >
          {action.requiresMandatoryNote
            ? 'سبب الإجراء / الملاحظات التوضيحية'
            : 'ملاحظات إضافية (اختياري)'}{' '}
          {action.requiresMandatoryNote ? (
            <span className="text-[#b91c1c]">*</span>
          ) : null}
        </label>
        <Textarea
          id="transition-note-input"
          value={noteAr}
          onChange={(e) => setNoteAr(e.target.value)}
          placeholder={
            action.requiresMandatoryNote
              ? 'أدخل المبرر أو التعديلات المطلوبة بوضوح...'
              : 'يمكنك إضافة ملاحظة اختيارية توثق القرار...'
          }
          rows={4}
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
          variant={
            isFinalApproval ? 'gold' : isDangerAction ? 'danger' : 'primary'
          }
          disabled={submitting}
        >
          {submitting ? 'جاري التنفيذ...' : `تأكيد: ${action.labelAr}`}
        </Button>
      </div>
    </form>
  );
}

export function StatusTransitionModal({
  action,
  currentStatus,
  onClose,
  onConfirm,
}: StatusTransitionModalProps) {
  if (!action) return null;

  return (
    <ModalSheet
      open
      onClose={onClose}
      titleAr={
        action.isRecovery
          ? `إجراء استعادة: ${action.labelAr}`
          : `تأكيد الانتقال إلى «${action.labelAr}»`
      }
      descriptionAr={`الحالة الحالية: ${SUBMISSION_STATUS_LABELS_AR[currentStatus]}`}
    >
      <StatusTransitionForm
        key={`${currentStatus}-${action.toStatus}`}
        action={action}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    </ModalSheet>
  );
}
