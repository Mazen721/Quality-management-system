import { useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound } from 'lucide-react';
import {
  ROLE_ALLOWED_JOB_TITLES_AR,
  ROLE_DEFAULT_JOB_TITLE_AR,
  USER_ROLES,
  USER_ROLE_LABELS_AR,
  USER_ROLE_VALUES,
  createUserSchema,
  resetUserPasswordSchema,
  updateUserSchema,
  type CreateUserInput,
  type FacultyDto,
  type ResetUserPasswordInput,
  type UpdateUserInput,
  type UserDto,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-fields';
import { Input, Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError } from '@/lib/api-client';

export interface UserFormModalProps {
  open: boolean;
  editingUser: UserDto | null;
  faculties: readonly FacultyDto[];
  onClose: () => void;
  onSubmit: (
    payload: CreateUserInput | UpdateUserInput,
    userId?: string,
  ) => Promise<void>;
}

function UserFormBody({
  editingUser,
  faculties,
  onClose,
  onSubmit,
}: Omit<UserFormModalProps, 'open'>) {
  const activeFaculties = faculties.filter((fac) => fac.isActive);
  const initialRole = editingUser?.role ?? USER_ROLES.FACULTY_UNIT_DIRECTOR;

  const [fullNameAr, setFullNameAr] = useState(editingUser?.fullNameAr ?? '');
  const [email, setEmail] = useState(editingUser?.email ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>(initialRole);
  const [jobTitleAr, setJobTitleAr] = useState<UserJobTitleAr>(
    editingUser?.jobTitleAr ?? ROLE_DEFAULT_JOB_TITLE_AR[initialRole],
  );
  const [facultyId, setFacultyId] = useState(
    editingUser?.facultyId ?? activeFaculties[0]?.id ?? '',
  );
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const allowedTitles = ROLE_ALLOWED_JOB_TITLES_AR[role];
  const requiresFaculty = role === USER_ROLES.FACULTY_UNIT_DIRECTOR;

  function handleRoleChange(nextRole: UserRole) {
    setRole(nextRole);
    const nextAllowed = ROLE_ALLOWED_JOB_TITLES_AR[nextRole];
    if (!nextAllowed.includes(jobTitleAr)) {
      setJobTitleAr(ROLE_DEFAULT_JOB_TITLE_AR[nextRole]);
    }
    if (nextRole !== USER_ROLES.FACULTY_UNIT_DIRECTOR) {
      setFacultyId('');
    } else if (!facultyId && activeFaculties[0]) {
      setFacultyId(activeFaculties[0].id);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);

    if (editingUser) {
      const parsed = updateUserSchema.safeParse({
        fullNameAr,
        role,
        jobTitleAr,
        facultyId: requiresFaculty ? facultyId || null : null,
      });
      if (!parsed.success) {
        setErrorAr(
          parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات المستخدم.',
        );
        return;
      }

      setIsSaving(true);
      try {
        await onSubmit(parsed.data, editingUser.id);
        onClose();
      } catch (err) {
        setErrorAr(
          err instanceof ApiClientError
            ? err.messageAr
            : 'تعذر تحديث بيانات المستخدم.',
        );
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const parsed = createUserSchema.safeParse({
      fullNameAr,
      email,
      password,
      role,
      jobTitleAr,
      facultyId: requiresFaculty ? facultyId || null : null,
    });
    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات المستخدم.',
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
          : 'تعذر إنشاء حساب المستخدم.',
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
        <Label htmlFor="user-fullname">
          الاسم الكامل <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="user-fullname"
          placeholder="مثال: د. أحمد محمد علي"
          value={fullNameAr}
          onChange={(e) => setFullNameAr(e.target.value)}
          required
        />
      </div>

      {!editingUser ? (
        <>
          <div>
            <Label htmlFor="user-email">
              البريد الإلكتروني المؤسسي <span className="text-[#b91c1c]">*</span>
            </Label>
            <Input
              id="user-email"
              type="email"
              dir="ltr"
              placeholder="user@mnu.edu.eg"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="text-start"
              required
            />
          </div>

          <div>
            <Label htmlFor="user-password">
              كلمة المرور الابتدائية <span className="text-[#b91c1c]">*</span>
            </Label>
            <Input
              id="user-password"
              type="password"
              dir="ltr"
              placeholder="8 أحرف على الأقل تتضمن حرفاً ورقماً"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="text-start"
              required
            />
          </div>
        </>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="user-role">
            الدور الوظيفي <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="user-role"
            value={role}
            onChange={(e) => handleRoleChange(e.target.value as UserRole)}
          >
            {USER_ROLE_VALUES.map((roleVal) => (
              <option key={roleVal} value={roleVal}>
                {USER_ROLE_LABELS_AR[roleVal]}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label htmlFor="user-job-title">
            المسمى الوظيفي <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="user-job-title"
            value={jobTitleAr}
            onChange={(e) => setJobTitleAr(e.target.value as UserJobTitleAr)}
          >
            {allowedTitles.map((title) => (
              <option key={title} value={title}>
                {title}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {requiresFaculty ? (
        <div>
          <Label htmlFor="user-faculty">
            الكلية المرتبطة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="user-faculty"
            value={facultyId}
            onChange={(e) => setFacultyId(e.target.value)}
            required
          >
            <option value="">اختر الكلية النشطة...</option>
            {activeFaculties.map((fac) => (
              <option key={fac.id} value={fac.id}>
                {fac.nameAr} ({fac.code})
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving
            ? 'جاري الحفظ...'
            : editingUser
              ? 'حفظ التعديلات'
              : 'إنشاء الحساب'}
        </Button>
      </div>
    </form>
  );
}

export function UserFormModal({
  open,
  editingUser,
  faculties,
  onClose,
  onSubmit,
}: UserFormModalProps) {
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      titleAr={editingUser ? 'تعديل حساب المستخدم' : 'إضافة مستخدم جديد'}
      descriptionAr="تعديل الدور الوظيفي أو الكلية المرتبطة يبطل الجلسات الحالية للمستخدم فوراً."
    >
      {open ? (
        <UserFormBody
          key={editingUser?.id ?? 'create-user'}
          editingUser={editingUser}
          faculties={faculties}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ModalSheet>
  );
}

export interface ResetPasswordModalProps {
  user: UserDto | null;
  onClose: () => void;
  onSubmit: (userId: string, payload: ResetUserPasswordInput) => Promise<void>;
}

function ResetPasswordBody({
  user,
  onClose,
  onSubmit,
}: {
  user: UserDto;
  onClose: () => void;
  onSubmit: (userId: string, payload: ResetUserPasswordInput) => Promise<void>;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);

    const parsed = resetUserPasswordSchema.safeParse({ newPassword });
    if (!parsed.success) {
      setErrorAr(parsed.error.issues[0]?.message ?? 'كلمة المرور غير صالحة.');
      return;
    }

    setIsSaving(true);
    try {
      await onSubmit(user.id, parsed.data);
      onClose();
    } catch (err) {
      setErrorAr(
        err instanceof ApiClientError
          ? err.messageAr
          : 'تعذر إعادة تعيين كلمة المرور.',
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
        <Label htmlFor="admin-reset-password">
          كلمة المرور الجديدة <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="admin-reset-password"
          type="password"
          dir="ltr"
          placeholder="8 أحرف على الأقل تتضمن حرفاً ورقماً"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
        />
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button type="submit" disabled={isSaving}>
          <KeyRound className="h-4 w-4" aria-hidden="true" />
          <span>{isSaving ? 'جاري الحفظ...' : 'تعيين كلمة المرور'}</span>
        </Button>
      </div>
    </form>
  );
}

export function ResetPasswordModal({
  user,
  onClose,
  onSubmit,
}: ResetPasswordModalProps) {
  return (
    <ModalSheet
      open={Boolean(user)}
      onClose={onClose}
      titleAr="إعادة تعيين كلمة المرور"
      descriptionAr={
        user
          ? `تعيين كلمة مرور جديدة لحساب ${user.fullNameAr} وإبطال جميع جلساته النشطة.`
          : undefined
      }
    >
      {user ? (
        <ResetPasswordBody
          key={user.id}
          user={user}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ModalSheet>
  );
}
