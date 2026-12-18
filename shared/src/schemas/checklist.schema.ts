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
  itemKey: ChecklistItemKey;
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
  updatedAt: string;
}

export interface ChecklistFacultyPageDto {
  facultyId: string;
  facultyNameAr: string;
  counts: ChecklistCountsDto;
  /** Slots in display order, university plan first. */
  slots: ChecklistSlotDto[];
  /** What the current actor may do on this page. */
  permissions: {
    canUpload: boolean;
    canReview: boolean;
    canUploadUniversityPlan: boolean;
  };
}

export interface ChecklistVersionDto {
  versionNumber: number;
  originalFilename: string;
  fileFormat: ChecklistFileFormat;
  byteSize: number;
  uploadedAt: string;
  uploadedByNameAr: string | null;
  uploadNoteAr: string | null;
  isCurrent: boolean;
}
