import { z } from 'zod';
import { objectIdSchema, optionalNoteTextSchema } from './common.schema.js';

/**
 * 002-simplify-checklist: the fixed 13-item faculty checklist from the
 * supervisor's PDF. One slot per counted document; multi-year items and
 * programs expand to one slot each. Item 1 (university strategic plan) is a
 * single centre-owned slot shown in every faculty page, never counted.
 */

export const CHECKLIST_STATUSES = {
  MISSING: 'MISSING',
  WAITING_REVIEW: 'WAITING_REVIEW',
  NEEDS_MODIFICATION: 'NEEDS_MODIFICATION',
  APPROVED: 'APPROVED',
} as const;

export type ChecklistStatus =
  (typeof CHECKLIST_STATUSES)[keyof typeof CHECKLIST_STATUSES];

export const CHECKLIST_STATUS_VALUES = [
  CHECKLIST_STATUSES.MISSING,
  CHECKLIST_STATUSES.WAITING_REVIEW,
  CHECKLIST_STATUSES.NEEDS_MODIFICATION,
  CHECKLIST_STATUSES.APPROVED,
] as const;

export const CHECKLIST_STATUS_LABELS_AR: Record<ChecklistStatus, string> = {
  [CHECKLIST_STATUSES.MISSING]: 'ناقص',
  [CHECKLIST_STATUSES.WAITING_REVIEW]: 'مستني المراجعة',
  [CHECKLIST_STATUSES.NEEDS_MODIFICATION]: 'محتاج تعديل',
  [CHECKLIST_STATUSES.APPROVED]: 'معتمد',
};

export const CHECKLIST_FILE_FORMATS = {
  PDF: 'PDF',
  DOCX: 'DOCX',
  XLSX: 'XLSX',
  MP4: 'MP4',
} as const;

export type ChecklistFileFormat =
  (typeof CHECKLIST_FILE_FORMATS)[keyof typeof CHECKLIST_FILE_FORMATS];

export const CHECKLIST_FILE_FORMAT_VALUES = [
  CHECKLIST_FILE_FORMATS.PDF,
  CHECKLIST_FILE_FORMATS.DOCX,
  CHECKLIST_FILE_FORMATS.XLSX,
  CHECKLIST_FILE_FORMATS.MP4,
] as const;

/** Document slots keep the platform-wide 25 MB cap; video gets more room. */
export const CHECKLIST_DOCUMENT_MAX_MB = 25;
export const CHECKLIST_VIDEO_MAX_MB = 100;

export const CHECKLIST_ITEM_KEYS = {
  UNIVERSITY_STRATEGIC_PLAN: 'university-strategic-plan',
  FACULTY_STRATEGIC_PLAN: 'faculty-strategic-plan',
  UNDERGRAD_BYLAW: 'undergrad-bylaw',
  POSTGRAD_BYLAW: 'postgrad-bylaw',
  SELF_STUDY: 'self-study',
  ANNUAL_REPORT: 'annual-report',
  SUPPORTING_DOCS_INDEX: 'supporting-docs-index',
  UNIT_MANAGER_SELECTION: 'unit-manager-selection',
  EVACUATION_VIDEO: 'evacuation-video',
  TRAINING_PLAN: 'training-plan',
  TEACHING_STRATEGIES: 'teaching-strategies',
  STUDENT_GUIDE: 'student-guide',
  PROGRAM: 'program',
} as const;

export type ChecklistItemKey =
  (typeof CHECKLIST_ITEM_KEYS)[keyof typeof CHECKLIST_ITEM_KEYS];

export interface ChecklistTemplateItem {
  /** 1..13, the number in the supervisor's PDF. */
  groupNumber: number;
  itemKey: ChecklistItemKey;
  titleAr: string;
  /** 'document' slots take PDF/DOCX/XLSX; 'video' slots take MP4. */
  fileKind: 'document' | 'video';
  /** Sub-slot labels for multi-slot items; empty = single slot. */
  subLabels: readonly string[];
  /** Item 1 only: centre-owned, shown everywhere, excluded from %. */
  isUniversityPlan?: boolean;
  /** Item 13 only: one slot per active program of the faculty. */
  isProgramItem?: boolean;
}

export const CHECKLIST_TEMPLATE: readonly ChecklistTemplateItem[] = [
  {
    groupNumber: 1,
    itemKey: CHECKLIST_ITEM_KEYS.UNIVERSITY_STRATEGIC_PLAN,
    titleAr: 'الخطة الاستراتيجية للجامعة',
    fileKind: 'document',
    subLabels: [],
    isUniversityPlan: true,
  },
  {
    groupNumber: 2,
    itemKey: CHECKLIST_ITEM_KEYS.FACULTY_STRATEGIC_PLAN,
    titleAr: 'الخطة الاستراتيجية للكلية',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 3,
    itemKey: CHECKLIST_ITEM_KEYS.UNDERGRAD_BYLAW,
    titleAr: 'اللائحة الدراسية — المرحلة الجامعية الأولى',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 4,
    itemKey: CHECKLIST_ITEM_KEYS.POSTGRAD_BYLAW,
    titleAr: 'اللائحة الدراسية — مرحلة الدراسات العليا',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 5,
    itemKey: CHECKLIST_ITEM_KEYS.SELF_STUDY,
    titleAr: 'الدراسة الذاتية للكلية (اللغة العربية)',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 6,
    itemKey: CHECKLIST_ITEM_KEYS.ANNUAL_REPORT,
    titleAr: 'التقارير السنوية لآخر 3 سنوات',
    fileKind: 'document',
    subLabels: ['2024', '2025', '2026'],
  },
  {
    groupNumber: 7,
    itemKey: CHECKLIST_ITEM_KEYS.SUPPORTING_DOCS_INDEX,
    titleAr: 'فهرس الوثائق الداعمة بالعنوان والرقم كما في الدراسة الذاتية',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 8,
    itemKey: CHECKLIST_ITEM_KEYS.UNIT_MANAGER_SELECTION,
    titleAr: 'إجراءات اختيار مديري الوحدات',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 9,
    itemKey: CHECKLIST_ITEM_KEYS.EVACUATION_VIDEO,
    titleAr: 'فيديو تجربة الإخلاء لكل عام جامعي',
    fileKind: 'video',
    subLabels: ['2023 / 2024', '2024 / 2025', '2025 / 2026'],
  },
  {
    groupNumber: 10,
    itemKey: CHECKLIST_ITEM_KEYS.TRAINING_PLAN,
    titleAr: 'الخطة التدريبية السنوية المعتمدة',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 11,
    itemKey: CHECKLIST_ITEM_KEYS.TEACHING_STRATEGIES,
    titleAr: 'استراتيجيات التعليم والتعلم المعتمدة',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 12,
    itemKey: CHECKLIST_ITEM_KEYS.STUDENT_GUIDE,
    titleAr: 'دليل الطالب',
    fileKind: 'document',
    subLabels: [],
  },
  {
    groupNumber: 13,
    itemKey: CHECKLIST_ITEM_KEYS.PROGRAM,
    titleAr: 'البرامج',
    fileKind: 'document',
    subLabels: [],
    isProgramItem: true,
  },
] as const;

export const checklistFacultyIdParamSchema = z.object({
  facultyId: objectIdSchema,
});

export const checklistSlotIdParamSchema = z.object({
  slotId: objectIdSchema,
});

export const checklistItemIdParamSchema = z.object({
  itemId: objectIdSchema,
});

/** Centre-editable checklist item shapes (2026-12-19 core round). */
export const CHECKLIST_ITEM_TYPES = {
  SINGLE: 'single',
  YEARLY: 'yearly',
  PROGRAM: 'program',
} as const;

export type ChecklistItemType =
  (typeof CHECKLIST_ITEM_TYPES)[keyof typeof CHECKLIST_ITEM_TYPES];

export const CHECKLIST_ITEM_TYPE_VALUES = [
  CHECKLIST_ITEM_TYPES.SINGLE,
  CHECKLIST_ITEM_TYPES.YEARLY,
  CHECKLIST_ITEM_TYPES.PROGRAM,
] as const;

export const CHECKLIST_ITEM_TYPE_LABELS_AR: Record<ChecklistItemType, string> = {
  [CHECKLIST_ITEM_TYPES.SINGLE]: 'ملف واحد',
  [CHECKLIST_ITEM_TYPES.YEARLY]: 'ملف لكل سنة',
  [CHECKLIST_ITEM_TYPES.PROGRAM]: 'ملف لكل برنامج',
};

/** Apply an item edit to the open faculty only, or to every faculty. */
export const CHECKLIST_ITEM_SCOPES = {
  FACULTY: 'faculty',
  ALL: 'all',
} as const;

export type ChecklistItemScope =
  (typeof CHECKLIST_ITEM_SCOPES)[keyof typeof CHECKLIST_ITEM_SCOPES];

const checklistItemTitleSchema = z
  .string({ required_error: 'لازم تكتب اسم البند.' })
  .trim()
  .min(2, 'اسم البند قصير جداً؛ اكتبه بوضوح.')
  .max(200, 'اسم البند طويل جداً (الحد الأقصى 200 حرف).');

const checklistItemScopeSchema = z.enum(
  [CHECKLIST_ITEM_SCOPES.FACULTY, CHECKLIST_ITEM_SCOPES.ALL],
  { required_error: 'اختار تطبيق التعديل على الكلية دي بس ولا كل الكليات.' },
);

/**
 * Optional per-item deadline (extras round). The centre chooses whether a
 * deadline exists at all — it is never forced. Sent as a calendar date
 * `YYYY-MM-DD` (Africa/Cairo day semantics) or null to clear it.
 */
export const checklistDeadlineDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'الموعد النهائي لازم يكون تاريخ صحيح.')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return (
      date.getUTCFullYear() === y &&
      date.getUTCMonth() === m - 1 &&
      date.getUTCDate() === d
    );
  }, 'الموعد النهائي لازم يكون تاريخ صحيح.');

export const addChecklistItemSchema = z.object({
  titleAr: checklistItemTitleSchema,
  itemType: z.enum(CHECKLIST_ITEM_TYPE_VALUES, {
    required_error: 'اختار نوع البند: ملف واحد، ولا ملف لكل سنة، ولا ملف لكل برنامج.',
  }),
  /** Yearly items only; defaults to the last 3 years when omitted. */
  years: z
    .array(
      z
        .string()
        .trim()
        .min(4, 'اسم السنة قصير جداً.')
        .max(20, 'اسم السنة طويل جداً.'),
    )
    .min(1, 'لازم سنة واحدة على الأقل للبند السنوي.')
    .max(10, 'عدد السنوات كبير جداً (الحد الأقصى 10).')
    .optional(),
  /** Optional deadline date; omit or null = no deadline at all. */
  deadlineAt: checklistDeadlineDateSchema.nullable().optional(),
  scope: checklistItemScopeSchema,
});

export type AddChecklistItemInput = z.infer<typeof addChecklistItemSchema>;

/** Set or clear (null) an item's optional deadline. */
export const setChecklistItemDeadlineSchema = z.object({
  deadlineAt: checklistDeadlineDateSchema.nullable(),
  scope: checklistItemScopeSchema,
});

export type SetChecklistItemDeadlineInput = z.infer<
  typeof setChecklistItemDeadlineSchema
>;

export const renameChecklistItemSchema = z.object({
  titleAr: checklistItemTitleSchema,
  scope: checklistItemScopeSchema,
});

export type RenameChecklistItemInput = z.infer<
  typeof renameChecklistItemSchema
>;

export const checklistItemScopeInputSchema = z.object({
  scope: checklistItemScopeSchema,
});

export type ChecklistItemScopeInput = z.infer<
  typeof checklistItemScopeInputSchema
>;

/** Default year labels for a new yearly item: the last 3 years. */
export function defaultChecklistYears(now = new Date()): string[] {
  const year = now.getFullYear();
  return [String(year - 2), String(year - 1), String(year)];
}

export const requestModificationSchema = z.object({
  noteAr: z
    .string({ required_error: 'لازم تكتب ملاحظة التعديل عشان الكلية تعرف المطلوب.' })
    .trim()
    .min(2, 'ملاحظة التعديل قصيرة جداً؛ اكتب المطلوب بوضوح.')
    .max(2000, 'ملاحظة التعديل طويلة جداً (الحد الأقصى 2000 حرف).'),
});

export type RequestModificationInput = z.infer<
  typeof requestModificationSchema
>;

export const checklistUploadFieldsSchema = z.object({
  noteAr: optionalNoteTextSchema,
});

const checklistOriginalFilenameSchema = z
  .string({ required_error: 'لازم اسم الملف يكون موجود.' })
  .trim()
  .min(1, 'لازم اسم الملف يكون موجود.')
  .max(255, 'اسم الملف طويل جداً (الحد الأقصى 255 حرف).');

const checklistByteSizeSchema = z
  .number({ required_error: 'لازم حجم الملف يكون معروف قبل الرفع.' })
  .int('حجم الملف غير صالح.')
  .positive('الملف المرفق فارغ ولا يحتوي على بيانات.')
  .max(
    CHECKLIST_VIDEO_MAX_MB * 1024 * 1024,
    `حجم الملف يتجاوز الحد الأقصى المسموح (${CHECKLIST_VIDEO_MAX_MB} ميجابايت للفيديو، و${CHECKLIST_DOCUMENT_MAX_MB} ميجابايت للمستندات).`,
  );

/**
 * Direct-to-Cloudinary upload (Vercel path): the API only signs an intent and
 * later verifies/registers the asset; file bytes never pass through the
 * Vercel function, so the ~4.5 MB request-body cap does not apply.
 */
export const checklistDirectUploadIntentSchema = z.object({
  originalFilename: checklistOriginalFilenameSchema,
  byteSize: checklistByteSizeSchema,
  noteAr: optionalNoteTextSchema,
});

export type ChecklistDirectUploadIntentInput = z.infer<
  typeof checklistDirectUploadIntentSchema
>;

export const checklistDirectUploadCompleteSchema = z.object({
  storageKey: z
    .string({ required_error: 'بيانات إتمام الرفع المباشر ناقصة.' })
    .trim()
    .min(1, 'بيانات إتمام الرفع المباشر ناقصة.')
    .max(1024, 'بيانات إتمام الرفع المباشر غير صالحة.'),
  originalFilename: checklistOriginalFilenameSchema,
  byteSize: checklistByteSizeSchema,
  noteAr: optionalNoteTextSchema,
});

export type ChecklistDirectUploadCompleteInput = z.infer<
  typeof checklistDirectUploadCompleteSchema
>;

export interface ChecklistDirectUploadIntentDto {
  uploadUrl: string;
  storageKey: string;
  /** Signed Cloudinary form fields; the browser adds only `file`. */
  fields: Record<string, string>;
  expiresAt: string;
}

export interface ChecklistFileUrlDto {
  /** Short-lived signed Cloudinary URL, or null for local storage. */
  url: string | null;
  expiresAt: string | null;
}

export interface ChecklistCountsDto {
  total: number;
  approved: number;
  uploaded: number;
  waitingReview: number;
  needsModification: number;
  missing: number;
  /** approved / total as a rounded integer percent (0 when total is 0). */
  percentage: number;
}

export interface ChecklistFacultyCardDto {
  facultyId: string;
  facultyNameAr: string;
  counts: ChecklistCountsDto;
}

export interface ChecklistHomeDto {
  university: ChecklistCountsDto;
  faculties: ChecklistFacultyCardDto[];
}

export interface ChecklistSlotDto {
  id: string;
  facultyId: string | null;
  programId: string | null;
  /** Template key, or a centre-created custom key. */
  itemKey: string;
  subKey: string;
  groupNumber: number;
  groupTitleAr: string;
  /** Slot label: item title, year label, or program name. */
  titleAr: string;
  /** True for sub-slots (years / programs) rendered indented under a group. */
  isSubSlot: boolean;
  fileKind: 'document' | 'video';
  countedInPercentage: boolean;
  isUniversityPlan: boolean;
  status: ChecklistStatus;
  currentVersion: {
    id: string;
    versionNumber: number;
    originalFilename: string;
    fileFormat: ChecklistFileFormat;
    byteSize: number;
    uploadedAt: string;
    uploadedByNameAr: string | null;
    uploadNoteAr: string | null;
  } | null;
  reviewNoteAr: string | null;
  reviewNoteAt: string | null;
  /** Optional centre deadline for this item (ISO), null = no deadline. */
  deadlineAt: string | null;
  /** How many uploaded versions this slot has (0 = never uploaded). */
  versionCount: number;
  updatedAt: string;
}

export interface ChecklistItemDto {
  id: string;
  facultyId: string;
  itemKey: string;
  titleAr: string;
  itemType: ChecklistItemType;
  years: string[];
  fileKind: 'document' | 'video';
  groupNumber: number;
  /** Optional centre deadline (ISO), null = no deadline at all. */
  deadlineAt: string | null;
  /** False = removed by the centre (files preserved, restorable). */
  isActive: boolean;
  isTemplate: boolean;
  /** Slots this item currently expands to (preserved slots when removed). */
  slotCount: number;
  approvedSlotCount: number;
  /** Preserved slots that already have an uploaded file. */
  filedSlotCount: number;
}

export interface ChecklistFacultyPageDto {
  facultyId: string;
  facultyNameAr: string;
  counts: ChecklistCountsDto;
  /** Slots in display order, university plan first. */
  slots: ChecklistSlotDto[];
  /** Item definitions incl. removed ones; only for centre/system admin. */
  items: ChecklistItemDto[];
  /** What the current actor may do on this page. */
  permissions: {
    canUpload: boolean;
    canReview: boolean;
    canUploadUniversityPlan: boolean;
    canEditItems: boolean;
  };
}

export interface ChecklistItemEditResultDto {
  action: 'added' | 'renamed' | 'removed' | 'restored' | 'deadline';
  scope: ChecklistItemScope;
  titleAr: string;
  results: Array<{
    facultyId: string;
    facultyNameAr: string;
    status: 'done' | 'skipped';
    messageAr: string;
    slotCount: number;
  }>;
}

/** What happened to one uploaded version. */
export const CHECKLIST_VERSION_OUTCOMES = {
  APPROVED: 'APPROVED',
  MODIFICATION_REQUESTED: 'MODIFICATION_REQUESTED',
  WAITING_REVIEW: 'WAITING_REVIEW',
  SUPERSEDED: 'SUPERSEDED',
} as const;

export type ChecklistVersionOutcome =
  (typeof CHECKLIST_VERSION_OUTCOMES)[keyof typeof CHECKLIST_VERSION_OUTCOMES];

export const CHECKLIST_VERSION_OUTCOME_VALUES = [
  CHECKLIST_VERSION_OUTCOMES.APPROVED,
  CHECKLIST_VERSION_OUTCOMES.MODIFICATION_REQUESTED,
  CHECKLIST_VERSION_OUTCOMES.WAITING_REVIEW,
  CHECKLIST_VERSION_OUTCOMES.SUPERSEDED,
] as const;

export const CHECKLIST_VERSION_OUTCOME_LABELS_AR: Record<
  ChecklistVersionOutcome,
  string
> = {
  [CHECKLIST_VERSION_OUTCOMES.APPROVED]: 'اتعتمدت',
  [CHECKLIST_VERSION_OUTCOMES.MODIFICATION_REQUESTED]: 'اتطلب تعديلها',
  [CHECKLIST_VERSION_OUTCOMES.WAITING_REVIEW]: 'مستنية المراجعة',
  [CHECKLIST_VERSION_OUTCOMES.SUPERSEDED]: 'نسخة قديمة اتبدلت',
};

export interface ChecklistVersionDto {
  id: string;
  versionNumber: number;
  originalFilename: string;
  fileFormat: ChecklistFileFormat;
  byteSize: number;
  uploadedAt: string;
  uploadedByNameAr: string | null;
  uploadNoteAr: string | null;
  isCurrent: boolean;
  outcome: ChecklistVersionOutcome;
  /** Centre note recorded on this version, when there is one. */
  reviewNoteAr: string | null;
  reviewedAt: string | null;
  reviewedByNameAr: string | null;
}

/**
 * Deadline day arithmetic in Africa/Cairo calendar days, shared by the
 * client badge, the server reminder sweep, and the report so all three
 * agree on "overdue". A deadline stored at noon UTC keeps the same
 * calendar date in Cairo and in UTC (Vercel) alike.
 */
export function checklistDeadlineToDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T12:00:00.000Z`);
}

function cairoDayNumber(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return Math.floor(
    Date.UTC(get('year'), get('month') - 1, get('day')) / 86_400_000,
  );
}

/** Whole Cairo calendar days from today until the deadline (negative = past). */
export function checklistDeadlineDaysRemaining(
  deadlineAt: string | Date,
  now: Date = new Date(),
): number {
  const deadline =
    deadlineAt instanceof Date ? deadlineAt : new Date(deadlineAt);
  return cairoDayNumber(deadline) - cairoDayNumber(now);
}

export type ChecklistDeadlineState =
  | 'none'
  | 'upcoming'
  | 'due-soon'
  | 'due-today'
  | 'overdue'
  | 'waiting-review'
  | 'approved';

/**
 * How a deadline should read for one slot. Only MISSING /
 * NEEDS_MODIFICATION can be "overdue" (red); a file already waiting for
 * the centre past its deadline is neutral, and approved never alarms.
 */
export function checklistDeadlineState(params: {
  deadlineAt: string | Date | null | undefined;
  status: ChecklistStatus;
  now?: Date;
}): { state: ChecklistDeadlineState; daysRemaining: number | null } {
  if (!params.deadlineAt) return { state: 'none', daysRemaining: null };
  const daysRemaining = checklistDeadlineDaysRemaining(
    params.deadlineAt,
    params.now,
  );
  if (params.status === CHECKLIST_STATUSES.APPROVED) {
    return { state: 'approved', daysRemaining };
  }
  if (params.status === CHECKLIST_STATUSES.WAITING_REVIEW) {
    return {
      state: daysRemaining < 0 ? 'waiting-review' : 'upcoming',
      daysRemaining,
    };
  }
  if (daysRemaining < 0) return { state: 'overdue', daysRemaining };
  if (daysRemaining === 0) return { state: 'due-today', daysRemaining };
  if (daysRemaining <= 7) return { state: 'due-soon', daysRemaining };
  return { state: 'upcoming', daysRemaining };
}
