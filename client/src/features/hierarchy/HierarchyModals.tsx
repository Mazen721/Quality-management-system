import { useState, type FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  createFacultySchema,
  createProgramSchema,
  updateFacultySchema,
  updateProgramSchema,
  type CreateFacultyInput,
  type CreateProgramInput,
  type FacultyDto,
  type ProgramDto,
  type UpdateFacultyInput,
  type UpdateProgramInput,
} from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Select, Textarea } from '@/components/ui/form-fields';
import { Input, Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';

export interface FacultyFormModalProps {
  open: boolean;
  editingFaculty: FacultyDto | null;
  onClose: () => void;
  onSubmit: (
    payload: CreateFacultyInput | UpdateFacultyInput,
    facultyId?: string,
  ) => Promise<void>;
}

function FacultyFormBody({
  editingFaculty,
  onClose,
  onSubmit,
}: Omit<FacultyFormModalProps, 'open'>) {
  const [nameAr, setNameAr] = useState(editingFaculty?.nameAr ?? '');
  const [code, setCode] = useState(editingFaculty?.code ?? '');
  const [descriptionAr, setDescriptionAr] = useState(
    editingFaculty?.descriptionAr ?? '',
  );
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);

    const raw = {
      nameAr,
      code,
      descriptionAr: descriptionAr.trim() === '' ? null : descriptionAr,
    };

    const schema = editingFaculty ? updateFacultySchema : createFacultySchema;
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الكلية.',
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSubmit(parsed.data, editingFaculty?.id);
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر حفظ بيانات الكلية، يرجى المحاولة مرة أخرى.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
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

      <div>
        <Label htmlFor="faculty-name">
          اسم الكلية <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="faculty-name"
          placeholder="مثال: كلية الهندسة"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
          required
        />
      </div>

      <div>
        <Label htmlFor="faculty-code">
          الرمز التعريفي <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="faculty-code"
          dir="ltr"
          placeholder="ENG"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="text-start uppercase"
          required
        />
      </div>

      <div>
        <Label htmlFor="faculty-description">وصف الكلية (اختياري)</Label>
        <Textarea
          id="faculty-description"
          placeholder="نبذة مختصرة عن الكلية ووحدة ضمان الجودة التابعة لها..."
          value={descriptionAr}
          onChange={(e) => setDescriptionAr(e.target.value)}
        />
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving
            ? 'جاري الحفظ...'
            : editingFaculty
              ? 'حفظ التعديلات'
              : 'إنشاء الكلية'}
        </Button>
      </div>
    </form>
  );
}

export function FacultyFormModal({
  open,
  editingFaculty,
  onClose,
  onSubmit,
}: FacultyFormModalProps) {
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      titleAr={editingFaculty ? 'تعديل بيانات الكلية' : 'إضافة كلية جديدة'}
      descriptionAr="أدخل الاسم الرسمي باللغة العربية والرمز التعريفي المعتمد للكلية."
    >
      {open ? (
        <FacultyFormBody
          key={editingFaculty?.id ?? 'create-faculty'}
          editingFaculty={editingFaculty}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ModalSheet>
  );
}

export interface ProgramFormModalProps {
  open: boolean;
  editingProgram: ProgramDto | null;
  faculties: readonly FacultyDto[];
  onClose: () => void;
  onSubmit: (
    payload: CreateProgramInput | UpdateProgramInput,
    programId?: string,
  ) => Promise<void>;
}

function ProgramFormBody({
  editingProgram,
  faculties,
  onClose,
  onSubmit,
}: Omit<ProgramFormModalProps, 'open'>) {
  const activeFaculties = faculties.filter((fac) => fac.isActive);
  const [facultyId, setFacultyId] = useState(
    editingProgram?.facultyId ?? activeFaculties[0]?.id ?? '',
  );
  const [nameAr, setNameAr] = useState(editingProgram?.nameAr ?? '');
  const [code, setCode] = useState(editingProgram?.code ?? '');
  const [degreeTypeAr, setDegreeTypeAr] = useState(
    editingProgram?.degreeTypeAr ?? 'بكالوريوس',
  );
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);

    if (editingProgram) {
      const parsed = updateProgramSchema.safeParse({
        nameAr,
        code,
        degreeTypeAr,
      });
      if (!parsed.success) {
        setErrorAr(
          parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات البرنامج.',
        );
        return;
      }
      setIsSaving(true);
      try {
        await onSubmit(parsed.data, editingProgram.id);
        onClose();
      } catch (err) {
        setErrorAr(
          err instanceof ApiClientError
            ? err.messageAr
            : 'تعذر حفظ بيانات البرنامج الأكاديمي.',
        );
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const parsed = createProgramSchema.safeParse({
      facultyId,
      nameAr,
      code,
      degreeTypeAr,
    });
    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات البرنامج.',
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSubmit(parsed.data);
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر إنشاء البرنامج الأكاديمي.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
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

      {!editingProgram ? (
        <div>
          <Label htmlFor="program-faculty">
            الكلية التابعة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="program-faculty"
            value={facultyId}
            onChange={(e) => setFacultyId(e.target.value)}
            required
          >
            <option value="">اختر الكلية...</option>
            {activeFaculties.map((fac) => (
              <option key={fac.id} value={fac.id}>
                {fac.nameAr} ({fac.code})
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <div>
        <Label htmlFor="program-name">
          اسم البرنامج الأكاديمي <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="program-name"
          placeholder="مثال: برنامج هندسة البرمجيات"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="program-code">
            الرمز التعريفي <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="program-code"
            dir="ltr"
            placeholder="ENG-SE"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className="text-start uppercase"
            required
          />
        </div>

        <div>
          <Label htmlFor="program-degree">الدرجة العلمية</Label>
          <Select
            id="program-degree"
            value={degreeTypeAr}
            onChange={(e) => setDegreeTypeAr(e.target.value)}
          >
            <option value="بكالوريوس">بكالوريوس</option>
            <option value="دبلوم">دبلوم</option>
            <option value="ماجستير">ماجستير</option>
            <option value="دكتوراه">دكتوراه</option>
            <option value="دراسات عليا">دراسات عليا</option>
          </Select>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving
            ? 'جاري الحفظ...'
            : editingProgram
              ? 'حفظ التعديلات'
              : 'إنشاء البرنامج'}
        </Button>
      </div>
    </form>
  );
}

export function ProgramFormModal({
  open,
  editingProgram,
  faculties,
  onClose,
  onSubmit,
}: ProgramFormModalProps) {
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      titleAr={
        editingProgram ? 'تعديل البرنامج الأكاديمي' : 'إضافة برنامج أكاديمي جديد'
      }
      descriptionAr="اربط البرنامج بالكلية الأم وحدد الاسم العربي والرمز التعريفي."
    >
      {open ? (
        <ProgramFormBody
          key={editingProgram?.id ?? 'create-program'}
          editingProgram={editingProgram}
          faculties={faculties}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ModalSheet>
  );
}

export interface ConfirmActionModalProps {
  open: boolean;
  titleAr: string;
  messageAr: string;
  confirmLabelAr: string;
  confirmVariant?: 'primary' | 'danger';
  errorAr?: string | null;
  isBusy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ConfirmActionModal({
  open,
  titleAr,
  messageAr,
  confirmLabelAr,
  confirmVariant = 'danger',
  errorAr,
  isBusy = false,
  onClose,
  onConfirm,
}: ConfirmActionModalProps) {
  return (
    <ModalSheet open={open} onClose={onClose} titleAr={titleAr}>
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-[#334155]">{messageAr}</p>
        {errorAr ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border border-[#fca5a5] bg-[#fee2e2] px-3.5 py-2.5 text-sm text-[#7f1d1d]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorAr}</span>
          </div>
        ) : null}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            disabled={isBusy}
            onClick={onConfirm}
          >
            {isBusy ? 'جاري التنفيذ...' : confirmLabelAr}
          </Button>
        </div>
      </div>
    </ModalSheet>
  );
}
