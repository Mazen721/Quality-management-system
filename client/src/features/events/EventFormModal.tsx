import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import {
  ALLOWED_FILE_FORMAT_VALUES,
  ALLOWED_MAX_FILE_SIZE_MB,
  DOCUMENT_CATEGORY_PRESETS_AR,
  EVENT_PRIORITIES,
  EVENT_PRIORITY_LABELS_AR,
  EVENT_PRIORITY_VALUES,
  EVENT_SCOPES,
  EVENT_SCOPE_LABELS_AR,
  EVENT_SCOPE_VALUES,
  MIN_FILE_SIZE_MB,
  createEventSchema,
  updateEventSchema,
  type AllowedFileFormat,
  type CreateEventInput,
  type EventDto,
  type EventPriority,
  type EventScope,
  type FacultyDto,
  type ProgramDto,
  type UpdateEventInput,
} from '@qms/shared';
import { BidiText } from '@/components/shared/BidiText';
import { Button } from '@/components/ui/button';
import { Select, Textarea } from '@/components/ui/form-fields';
import { Input, Label } from '@/components/ui/input';
import { ModalSheet } from '@/components/ui/modal-sheet';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { toDateTimeLocalValue } from './event-formatters';

export interface EventFormModalProps {
  open: boolean;
  editingEvent: EventDto | null;
  onClose: () => void;
  onSubmit: (
    payload: CreateEventInput | UpdateEventInput,
    eventId?: string,
  ) => Promise<void>;
}

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';

function EventFormBody({
  editingEvent,
  onClose,
  onSubmit,
}: Omit<EventFormModalProps, 'open'>) {
  const initialIsPreset = editingEvent
    ? (DOCUMENT_CATEGORY_PRESETS_AR as readonly string[]).includes(
        editingEvent.documentCategoryAr,
      )
    : true;

  const [titleAr, setTitleAr] = useState(editingEvent?.titleAr ?? '');
  const [categorySelect, setCategorySelect] = useState(
    editingEvent
      ? initialIsPreset
        ? editingEvent.documentCategoryAr
        : CUSTOM_CATEGORY_VALUE
      : DOCUMENT_CATEGORY_PRESETS_AR[0],
  );
  const [customCategoryAr, setCustomCategoryAr] = useState(
    editingEvent && !initialIsPreset ? editingEvent.documentCategoryAr : '',
  );
  const [descriptionAr, setDescriptionAr] = useState(
    editingEvent?.descriptionAr ?? '',
  );
  const [dueDate, setDueDate] = useState(
    toDateTimeLocalValue(editingEvent?.dueDate),
  );
  const [priority, setPriority] = useState<EventPriority>(
    editingEvent?.priority ?? EVENT_PRIORITIES.NORMAL,
  );
  const [scope, setScope] = useState<EventScope>(
    editingEvent?.scope ?? EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
  );
  const [targetFacultyId, setTargetFacultyId] = useState(
    editingEvent?.targetFacultyId ?? '',
  );
  const [targetProgramId, setTargetProgramId] = useState(
    editingEvent?.targetProgramId ?? '',
  );
  const [allowedFormats, setAllowedFormats] = useState<AllowedFileFormat[]>(
    editingEvent?.allowedFormats ?? [...ALLOWED_FILE_FORMAT_VALUES],
  );
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(
    String(editingEvent?.maxFileSizeMb ?? ALLOWED_MAX_FILE_SIZE_MB),
  );
  const [isVisibleToUnits, setIsVisibleToUnits] = useState(
    editingEvent?.isVisibleToUnits ?? false,
  );
  const [standardCode, setStandardCode] = useState(
    editingEvent?.standardRef?.standardCode ?? '',
  );
  const [criterionCode, setCriterionCode] = useState(
    editingEvent?.standardRef?.criterionCode ?? '',
  );
  const [domainNameAr, setDomainNameAr] = useState(
    editingEvent?.standardRef?.domainNameAr ?? '',
  );
  const [errorAr, setErrorAr] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const facultiesQuery = useQuery({
    queryKey: ['faculties', 'active-for-events'],
    queryFn: async () => {
      const res = await apiRequest<FacultyDto[]>('/faculties?isActive=true&limit=100');
      return res.data;
    },
  });

  const programsQuery = useQuery({
    queryKey: ['programs', 'active-for-events'],
    queryFn: async () => {
      const res = await apiRequest<ProgramDto[]>('/programs?isActive=true&limit=100');
      return res.data;
    },
  });

  const activeFaculties = facultiesQuery.data ?? [];
  const activePrograms = (programsQuery.data ?? []).filter(
    (prog) => prog.faculty?.isActive !== false,
  );

  const scopeLocked = editingEvent?.hasBeenPublished === true;

  function toggleFormat(format: AllowedFileFormat) {
    setAllowedFormats((prev) =>
      prev.includes(format)
        ? prev.filter((item) => item !== format)
        : [...prev, format],
    );
  }

  function buildStandardRef() {
    const ref: Record<string, string> = {};
    if (standardCode.trim()) ref.standardCode = standardCode.trim();
    if (criterionCode.trim()) ref.criterionCode = criterionCode.trim();
    if (domainNameAr.trim()) ref.domainNameAr = domainNameAr.trim();
    return Object.keys(ref).length > 0 ? ref : null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorAr(null);

    const documentCategoryAr =
      categorySelect === CUSTOM_CATEGORY_VALUE ? customCategoryAr : categorySelect;

    const basePayload = {
      titleAr,
      documentCategoryAr,
      descriptionAr,
      dueDate: dueDate ? new Date(dueDate).toISOString() : dueDate,
      priority,
      allowedFormats,
      maxFileSizeMb: Number(maxFileSizeMb),
      standardRef: buildStandardRef(),
      ...(!scopeLocked
        ? {
            scope,
            targetFacultyId:
              scope === EVENT_SCOPES.SINGLE_FACULTY ? targetFacultyId || null : null,
            targetProgramId:
              scope === EVENT_SCOPES.SINGLE_PROGRAM ? targetProgramId || null : null,
          }
        : {}),
    };

    if (editingEvent) {
      const parsed = updateEventSchema.safeParse(basePayload);
      if (!parsed.success) {
        setErrorAr(
          parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الحدث.',
        );
        return;
      }

      setIsSaving(true);
      try {
        await onSubmit(parsed.data, editingEvent.id);
        onClose();
      } catch (err) {
        setErrorAr(
          err instanceof ApiClientError
            ? err.messageAr
            : 'تعذر تحديث بيانات الحدث، يرجى المحاولة مرة أخرى.',
        );
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const parsed = createEventSchema.safeParse({
      ...basePayload,
      scope,
      targetFacultyId:
        scope === EVENT_SCOPES.SINGLE_FACULTY ? targetFacultyId || null : null,
      targetProgramId:
        scope === EVENT_SCOPES.SINGLE_PROGRAM ? targetProgramId || null : null,
      isVisibleToUnits,
    });

    if (!parsed.success) {
      setErrorAr(
        parsed.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الحدث.',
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
          : 'تعذر إنشاء الحدث، يرجى المحاولة مرة أخرى.',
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
        <Label htmlFor="event-title">
          عنوان الحدث <span className="text-[#b91c1c]">*</span>
        </Label>
        <Input
          id="event-title"
          placeholder="مثال: تسليم تقرير الدراسة الذاتية للعام الأكاديمي"
          value={titleAr}
          onChange={(e) => setTitleAr(e.target.value)}
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="event-category">
            تصنيف الوثيقة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="event-category"
            value={categorySelect}
            onChange={(e) => setCategorySelect(e.target.value)}
          >
            {DOCUMENT_CATEGORY_PRESETS_AR.map((preset) => (
              <option key={preset} value={preset}>
                {preset}
              </option>
            ))}
            <option value={CUSTOM_CATEGORY_VALUE}>تصنيف مخصص...</option>
          </Select>
        </div>

        <div>
          <Label htmlFor="event-priority">الأولوية</Label>
          <Select
            id="event-priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as EventPriority)}
          >
            {EVENT_PRIORITY_VALUES.map((val) => (
              <option key={val} value={val}>
                {EVENT_PRIORITY_LABELS_AR[val]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {categorySelect === CUSTOM_CATEGORY_VALUE ? (
        <div>
          <Label htmlFor="event-custom-category">
            اسم التصنيف المخصص <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="event-custom-category"
            placeholder="أدخل تصنيف الوثيقة باللغة العربية..."
            value={customCategoryAr}
            onChange={(e) => setCustomCategoryAr(e.target.value)}
            required
          />
        </div>
      ) : null}

      <div>
        <Label htmlFor="event-description">
          الوصف والتعليمات <span className="text-[#b91c1c]">*</span>
        </Label>
        <Textarea
          id="event-description"
          placeholder="اكتب التعليمات التفصيلية ومتطلبات إعداد الوثيقة..."
          value={descriptionAr}
          onChange={(e) => setDescriptionAr(e.target.value)}
          required
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="event-due-date">
            تاريخ ووقت الاستحقاق <span className="text-[#b91c1c]">*</span>
          </Label>
          <Input
            id="event-due-date"
            type="datetime-local"
            dir="ltr"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="text-start tabular-nums"
            required
          />
        </div>

        <div>
          <Label htmlFor="event-max-size">
            الحد الأقصى لحجم الملف (ميجابايت)
          </Label>
          <Input
            id="event-max-size"
            type="number"
            min={MIN_FILE_SIZE_MB}
            max={ALLOWED_MAX_FILE_SIZE_MB}
            dir="ltr"
            value={maxFileSizeMb}
            onChange={(e) => setMaxFileSizeMb(e.target.value)}
            className="text-start tabular-nums"
          />
        </div>
      </div>

      <div>
        <Label htmlFor="event-scope">
          النطاق المستهدف <span className="text-[#b91c1c]">*</span>
        </Label>
        <Select
          id="event-scope"
          value={scope}
          disabled={scopeLocked}
          onChange={(e) => {
            setScope(e.target.value as EventScope);
            setTargetFacultyId('');
            setTargetProgramId('');
          }}
        >
          {EVENT_SCOPE_VALUES.map((val) => (
            <option key={val} value={val}>
              {EVENT_SCOPE_LABELS_AR[val]}
            </option>
          ))}
        </Select>
        {scopeLocked ? (
          <p className="mt-1 text-xs text-[#64748b]">
            لا يمكن تغيير النطاق المستهدف بعد نشر الحدث لأول مرة.
          </p>
        ) : null}
      </div>

      {!scopeLocked && scope === EVENT_SCOPES.SINGLE_FACULTY ? (
        <div>
          <Label htmlFor="event-target-faculty">
            الكلية المستهدفة <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="event-target-faculty"
            value={targetFacultyId}
            onChange={(e) => setTargetFacultyId(e.target.value)}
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

      {!scopeLocked && scope === EVENT_SCOPES.SINGLE_PROGRAM ? (
        <div>
          <Label htmlFor="event-target-program">
            البرنامج الأكاديمي المستهدف <span className="text-[#b91c1c]">*</span>
          </Label>
          <Select
            id="event-target-program"
            value={targetProgramId}
            onChange={(e) => setTargetProgramId(e.target.value)}
            required
          >
            <option value="">اختر البرنامج الأكاديمي...</option>
            {activePrograms.map((prog) => (
              <option key={prog.id} value={prog.id}>
                {prog.nameAr} — {prog.faculty?.nameAr ?? ''} ({prog.code})
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      <div>
        <span className="mb-1.5 block text-sm font-semibold text-navy-dark">
          صيغ الملفات المسموحة <span className="text-[#b91c1c]">*</span>
        </span>
        <div className="flex flex-wrap gap-2">
          {ALLOWED_FILE_FORMAT_VALUES.map((format) => {
            const checked = allowedFormats.includes(format);
            return (
              <label
                key={format}
                className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] border border-[#cbd5e1] bg-white px-3.5 py-2 text-sm font-semibold text-navy-dark hover:bg-canvas"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleFormat(format)}
                  className="h-4 w-4 accent-[#122f4a]"
                />
                <BidiText>{format}</BidiText>
              </label>
            );
          })}
        </div>
      </div>

      {!editingEvent ? (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[12px] border border-[#e2e8f0] bg-surface-muted px-3.5 py-2.5 text-sm font-semibold text-navy-dark">
          <input
            type="checkbox"
            checked={isVisibleToUnits}
            onChange={(e) => setIsVisibleToUnits(e.target.checked)}
            className="h-4 w-4 accent-[#122f4a]"
          />
          <span>
            نشر الحدث مباشرة لوحدات الجودة بالكليات (ظاهر) بدلاً من حفظه كمسودة
            مخفية
          </span>
        </label>
      ) : null}

      <div className="space-y-3 rounded-[12px] border border-[#e2e8f0] bg-surface-muted p-3.5">
        <p className="text-xs font-bold text-navy-dark">
          ربط معيار الاعتماد (اختياري)
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="event-std-code">رمز المعيار</Label>
            <Input
              id="event-std-code"
              dir="ltr"
              placeholder="STD-01"
              value={standardCode}
              onChange={(e) => setStandardCode(e.target.value)}
              className="text-start"
            />
          </div>
          <div>
            <Label htmlFor="event-crit-code">رمز المؤشر</Label>
            <Input
              id="event-crit-code"
              dir="ltr"
              placeholder="CR-01"
              value={criterionCode}
              onChange={(e) => setCriterionCode(e.target.value)}
              className="text-start"
            />
          </div>
          <div>
            <Label htmlFor="event-domain-name">المجال بالعربية</Label>
            <Input
              id="event-domain-name"
              placeholder="التخطيط الاستراتيجي"
              value={domainNameAr}
              onChange={(e) => setDomainNameAr(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>
          إلغاء
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving
            ? 'جاري الحفظ...'
            : editingEvent
              ? 'حفظ التعديلات'
              : 'إنشاء الحدث'}
        </Button>
      </div>
    </form>
  );
}

export function EventFormModal({
  open,
  editingEvent,
  onClose,
  onSubmit,
}: EventFormModalProps) {
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      maxWidthClassName="md:max-w-[640px]"
      titleAr={editingEvent ? 'تعديل حدث رفع الوثيقة' : 'إنشاء حدث رفع وثيقة جديد'}
      descriptionAr="حدد التصنيف، النطاق المستهدف، تاريخ الاستحقاق، وشروط الملفات المسموحة."
    >
      {open ? (
        <EventFormBody
          key={editingEvent?.id ?? 'create-event'}
          editingEvent={editingEvent}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </ModalSheet>
  );
}
