import { useState, type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { updateEventClosureSchema, type EventDto } from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-fields';
import { Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';

export interface EventClosureModalProps {
  event: EventDto | null;
  onClose: () => void;
  onConfirm: (eventId: string, isClosed: boolean, reasonAr: string | null) => Promise<void>;
}

function EventClosureBody({
  event,
  onClose,
  onConfirm,
}: {
  event: EventDto;
  onClose: () => void;
  onConfirm: (eventId: string, isClosed: boolean, reasonAr: string | null) => Promise<void>;
}) {
  const [reasonAr, setReasonAr] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const nextIsClosed = !event.isClosed;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorAr(null);

    const parsed = updateEventClosureSchema.safeParse({
      isClosed: nextIsClosed,
      reasonAr: reasonAr.trim() === '' ? null : reasonAr,
    });
    if (!parsed.success) {
      setErrorAr(parsed.error.issues[0]?.message ?? 'يرجى التحقق من البيانات المدخلة.');
      return;
    }

    setIsBusy(true);
    try {
      await onConfirm(event.id, nextIsClosed, parsed.data.reasonAr ?? null);
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر تحديث حالة إغلاق الحدث.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <p className="text-sm leading-relaxed text-[#334155]">
        {nextIsClosed
          ? `سيؤدي إغلاق الحدث «${event.titleAr}» إلى إيقاف رفع الإصدارات وتعديلات الحالة والملاحظات عبر جميع التسليمات المرتبطة به، مع إبقاء المعاينة والتحميل متاحين.`
          : `سيؤدي إعادة فتح الحدث «${event.titleAr}» إلى استئناف استقبال الملفات وإجراءات المراجعة من الحالة السابقة لكل تسليم.`}
      </p>

      {errorAr ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorAr}</span>
        </div>
      ) : null}

      <div>
        <Label htmlFor="closure-reason">
          {nextIsClosed ? 'سبب الإغلاق (اختياري)' : 'ملاحظة إعادة الفتح (اختياري)'}
        </Label>
        <Textarea
          id="closure-reason"
          placeholder="أدخل السبب أو الملاحظة التوثيقية ليتم تسجيلها في سجل التدقيق..."
          value={reasonAr}
          onChange={(e) => setReasonAr(e.target.value)}
        />
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button
          type="submit"
          variant={nextIsClosed ? 'danger' : 'primary'}
          disabled={isBusy}
        >
          {isBusy
            ? 'جاري التنفيذ...'
            : nextIsClosed
              ? 'إغلاق الحدث'
              : 'إعادة فتح الحدث'}
        </Button>
      </div>
    </form>
  );
}

export function EventClosureModal({
  event,
  onClose,
  onConfirm,
}: EventClosureModalProps) {
  return (
    <ModalSheet
      open={event !== null}
      onClose={onClose}
      titleAr={event?.isClosed ? 'إعادة فتح الحدث' : 'إغلاق الحدث يدوياً'}
    >
      {event ? (
        <EventClosureBody
          key={`${event.id}-${String(event.isClosed)}`}
          event={event}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </ModalSheet>
  );
}
