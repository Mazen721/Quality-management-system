import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { changePasswordSchema, type LoginResponseDto } from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { useAuth } from './useAuth';

export interface ChangePasswordModalProps {
  open: boolean;
  onClose: () => void;
}

export function ChangePasswordModal({ open, onClose }: ChangePasswordModalProps) {
  const { applySession } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [successAr, setSuccessAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function resetAndClose() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrorAr(null);
    setSuccessAr(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);
    setSuccessAr(null);

    if (newPassword !== confirmPassword) {
      setErrorAr('تأكيد كلمة المرور الجديدة غير متطابق.');
      return;
    }

    const parsed = changePasswordSchema.safeParse({
      currentPassword,
      newPassword,
    });
    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى مراجعة الحقول المدخلة.',
      );
      return;
    }

    setIsSaving(true);
    try {
      const res = await apiRequest<LoginResponseDto>('/auth/change-password', {
        method: 'PATCH',
        body: parsed.data,
      });
      applySession(res.data);
      setSuccessAr('تم تحديث كلمة المرور بنجاح.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorAr(err.messageAr);
      } else {
        setErrorAr('تعذر تحديث كلمة المرور، يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <ModalSheet
      open={open}
      onClose={resetAndClose}
      titleAr="تغيير كلمة المرور"
      descriptionAr="يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل وتحتوي على حرف ورقم."
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {errorAr ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorAr}</span>
          </div>
        ) : null}

        {successAr ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-[10px] border border-[#86efac] bg-[#dcfce7] px-3.5 py-2.5 text-sm text-[#14532d]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{successAr}</span>
          </div>
        ) : null}

        <div>
          <Label htmlFor="current-password">
            كلمة المرور الحالية <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="current-password"
            type="password"
            dir="ltr"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </div>

        <div>
          <Label htmlFor="new-password">
            كلمة المرور الجديدة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="new-password"
            type="password"
            dir="ltr"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
        </div>

        <div>
          <Label htmlFor="confirm-new-password">
            تأكيد كلمة المرور الجديدة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="confirm-new-password"
            type="password"
            dir="ltr"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={resetAndClose}>
            إغلاق
          </Button>
          <Button type="submit" disabled={isSaving}>
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>{isSaving ? 'جاري الحفظ...' : 'حفظ كلمة المرور'}</span>
          </Button>
        </div>
      </form>
    </ModalSheet>
  );
}
