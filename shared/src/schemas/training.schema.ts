import { z } from 'zod';
import { emptyStringToNull, objectIdSchema } from './common.schema.js';

/**
 * 003-training: the training-courses section added on top of the simplified
 * platform (doctor's first modification, 2026-12-17). One «التدريب» button
 * beside «الكليات»; training never affects faculty/university percentages.
 */

export const TRAINING_COURSE_STATUSES = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'PUBLISHED',
} as const;

export type TrainingCourseStatus =
  (typeof TRAINING_COURSE_STATUSES)[keyof typeof TRAINING_COURSE_STATUSES];

export const TRAINING_COURSE_STATUS_VALUES = [
  TRAINING_COURSE_STATUSES.DRAFT,
  TRAINING_COURSE_STATUSES.PUBLISHED,
] as const;

export const TRAINING_COURSE_STATUS_LABELS_AR: Record<
  TrainingCourseStatus,
  string
> = {
  [TRAINING_COURSE_STATUSES.DRAFT]: 'مسودة',
  [TRAINING_COURSE_STATUSES.PUBLISHED]: 'معلنة',
};

export const TRAINING_AUDIENCES = {
  ALL: 'ALL',
  FACULTY_MEMBERS: 'FACULTY_MEMBERS',
  STUDENTS: 'STUDENTS',
  ADMINISTRATIVE_STAFF: 'ADMINISTRATIVE_STAFF',
} as const;

export type TrainingAudience =
  (typeof TRAINING_AUDIENCES)[keyof typeof TRAINING_AUDIENCES];

export const TRAINING_AUDIENCE_VALUES = [
  TRAINING_AUDIENCES.ALL,
  TRAINING_AUDIENCES.FACULTY_MEMBERS,
  TRAINING_AUDIENCES.STUDENTS,
  TRAINING_AUDIENCES.ADMINISTRATIVE_STAFF,
] as const;

export const TRAINING_AUDIENCE_LABELS_AR: Record<TrainingAudience, string> = {
  [TRAINING_AUDIENCES.ALL]: 'الكل',
  [TRAINING_AUDIENCES.FACULTY_MEMBERS]: 'أعضاء هيئة التدريس',
  [TRAINING_AUDIENCES.STUDENTS]: 'الطلاب',
  [TRAINING_AUDIENCES.ADMINISTRATIVE_STAFF]: 'الجهاز الإداري',
};

/** UNIVERSITY = every faculty; FACULTIES = the named faculty list only. */
export const TRAINING_SCOPES = {
  UNIVERSITY: 'UNIVERSITY',
  FACULTIES: 'FACULTIES',
} as const;

export type TrainingScope =
  (typeof TRAINING_SCOPES)[keyof typeof TRAINING_SCOPES];

export const TRAINING_SCOPE_VALUES = [
  TRAINING_SCOPES.UNIVERSITY,
  TRAINING_SCOPES.FACULTIES,
] as const;

export const TRAINING_ATTACHMENT_KINDS = {
  PHOTO: 'PHOTO',
  REPORT: 'REPORT',
  ANALYSIS_REPORT: 'ANALYSIS_REPORT',
} as const;

export type TrainingAttachmentKind =
  (typeof TRAINING_ATTACHMENT_KINDS)[keyof typeof TRAINING_ATTACHMENT_KINDS];

export const TRAINING_ATTACHMENT_KIND_VALUES = [
  TRAINING_ATTACHMENT_KINDS.PHOTO,
  TRAINING_ATTACHMENT_KINDS.REPORT,
  TRAINING_ATTACHMENT_KINDS.ANALYSIS_REPORT,
] as const;

export const TRAINING_ATTACHMENT_KIND_LABELS_AR: Record<
  TrainingAttachmentKind,
  string
> = {
  [TRAINING_ATTACHMENT_KINDS.PHOTO]: 'صورة من الدورة',
  [TRAINING_ATTACHMENT_KINDS.REPORT]: 'تقرير الدورة',
  [TRAINING_ATTACHMENT_KINDS.ANALYSIS_REPORT]: 'تقرير تحليل نتائج التقييم',
};

export const TRAINING_ATTACHMENT_FORMATS = {
  PDF: 'PDF',
  DOCX: 'DOCX',
  XLSX: 'XLSX',
  JPG: 'JPG',
  PNG: 'PNG',
  WEBP: 'WEBP',
} as const;

export type TrainingAttachmentFormat =
  (typeof TRAINING_ATTACHMENT_FORMATS)[keyof typeof TRAINING_ATTACHMENT_FORMATS];

export const TRAINING_ATTACHMENT_FORMAT_VALUES = [
  TRAINING_ATTACHMENT_FORMATS.PDF,
  TRAINING_ATTACHMENT_FORMATS.DOCX,
  TRAINING_ATTACHMENT_FORMATS.XLSX,
  TRAINING_ATTACHMENT_FORMATS.JPG,
  TRAINING_ATTACHMENT_FORMATS.PNG,
  TRAINING_ATTACHMENT_FORMATS.WEBP,
] as const;

export const TRAINING_PHOTO_MAX_MB = 10;
export const TRAINING_DOCUMENT_MAX_MB = 25;

/** Fixed in-system evaluation questions (decision 7), each rated 1–5. */
export const TRAINING_EVALUATION_QUESTIONS = [
  { key: 'overallRating', labelAr: 'التقييم العام للدورة' },
  { key: 'lecturerRating', labelAr: 'تقييم المحاضر' },
  { key: 'contentRating', labelAr: 'محتوى الدورة' },
  { key: 'organizationRating', labelAr: 'تنظيم الدورة' },
  { key: 'benefitRating', labelAr: 'الاستفادة من الدورة' },
] as const;

export type TrainingEvaluationQuestionKey =
  (typeof TRAINING_EVALUATION_QUESTIONS)[number]['key'];

const optionalUrlSchema = (labelAr: string) =>
  z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(2048, `${labelAr} طويل جداً.`)
      .refine((value) => {
        try {
          const parsed = new URL(value);
          return (
            parsed.protocol === 'https:' &&
            parsed.username === '' &&
            parsed.password === ''
          );
        } catch {
          return false;
        }
      }, `${labelAr} غير صالح؛ اكتب لينك كامل يبدأ بـ https://`)
      .nullable()
      .optional(),
  );

const trainingCourseFieldsSchema = z.object({
  titleAr: z
    .string({ required_error: 'لازم تكتب اسم الدورة التدريبية.' })
    .trim()
    .min(3, 'اسم الدورة قصير جداً؛ اكتب اسم واضح للدورة.')
    .max(200, 'اسم الدورة طويل جداً (الحد الأقصى 200 حرف).'),
  descriptionAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(4000, 'تفاصيل الدورة طويلة جداً (الحد الأقصى 4000 حرف).')
      .nullable()
      .optional(),
  ),
  lecturerNameAr: z
    .string({ required_error: 'لازم تكتب اسم المحاضر.' })
    .trim()
    .min(3, 'اسم المحاضر قصير جداً؛ اكتب الاسم كامل.')
    .max(200, 'اسم المحاضر طويل جداً (الحد الأقصى 200 حرف).'),
  placeAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(200, 'مكان الدورة طويل جداً (الحد الأقصى 200 حرف).')
      .nullable()
      .optional(),
  ),
  startsAt: z
    .string({ required_error: 'لازم تحدد ميعاد الدورة.' })
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'ميعاد الدورة غير صالح؛ اختار تاريخ ووقت صحيحين.',
    }),
  audience: z.enum(TRAINING_AUDIENCE_VALUES, {
    required_error: 'لازم تحدد الفئة المستهدفة من الدورة.',
    invalid_type_error: 'الفئة المستهدفة غير صالحة.',
  }),
  scope: z.enum(TRAINING_SCOPE_VALUES, {
    required_error: 'لازم تحدد الدورة دي لمين: الجامعة كلها ولا كليات معينة.',
    invalid_type_error: 'نطاق الدورة غير صالح.',
  }),
  targetFacultyIds: z
    .array(objectIdSchema)
    .max(50, 'عدد الكليات المستهدفة كبير جداً.')
    .default([]),
  externalFormUrl: optionalUrlSchema('لينك نموذج التقييم الخارجي'),
  extraLinkUrl: optionalUrlSchema('اللينك الإضافي'),
});

function refineTrainingScope(
  value: { scope: TrainingScope; targetFacultyIds: string[] },
  ctx: z.RefinementCtx,
): void {
  if (
    value.scope === TRAINING_SCOPES.FACULTIES &&
    value.targetFacultyIds.length === 0
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetFacultyIds'],
      message: 'اختار كلية واحدة على الأقل، أو خلي الدورة للجامعة كلها.',
    });
  }
  if (new Set(value.targetFacultyIds).size !== value.targetFacultyIds.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetFacultyIds'],
      message: 'في كلية مكررة في الكليات المستهدفة؛ شيل التكرار.',
    });
  }
}

export const createTrainingCourseSchema = trainingCourseFieldsSchema
  .extend({
    status: z.enum(TRAINING_COURSE_STATUS_VALUES, {
      required_error: 'اختار: حفظ كمسودة ولا نشر على طول.',
      invalid_type_error: 'حالة الدورة غير صالحة.',
    }),
  })
  .superRefine(refineTrainingScope);

export type CreateTrainingCourseInput = z.infer<
  typeof createTrainingCourseSchema
>;

export const updateTrainingCourseSchema =
  trainingCourseFieldsSchema.superRefine(refineTrainingScope);

export type UpdateTrainingCourseInput = z.infer<
  typeof updateTrainingCourseSchema
>;

export const trainingCourseIdParamSchema = z.object({
  courseId: objectIdSchema,
});

export const trainingAttachmentIdParamSchema = z.object({
  courseId: objectIdSchema,
  attachmentId: objectIdSchema,
});

export const TRAINING_LIST_FILTERS = {
  ALL: 'ALL',
  UPCOMING: 'UPCOMING',
  PAST: 'PAST',
  MY_DRAFTS: 'MY_DRAFTS',
} as const;

export type TrainingListFilter =
  (typeof TRAINING_LIST_FILTERS)[keyof typeof TRAINING_LIST_FILTERS];

export const trainingListQuerySchema = z.object({
  filter: z
    .enum([
      TRAINING_LIST_FILTERS.ALL,
      TRAINING_LIST_FILTERS.UPCOMING,
      TRAINING_LIST_FILTERS.PAST,
      TRAINING_LIST_FILTERS.MY_DRAFTS,
    ])
    .default(TRAINING_LIST_FILTERS.ALL),
  page: z.coerce
    .number({ invalid_type_error: 'رقم الصفحة يجب أن يكون رقماً صحيحاً.' })
    .int('رقم الصفحة يجب أن يكون عدداً صحيحاً.')
    .min(1, 'رقم الصفحة يجب أن يبدأ من 1.')
    .default(1),
  limit: z.coerce
    .number({ invalid_type_error: 'حد العناصر يجب أن يكون رقماً صحيحاً.' })
    .int('حد العناصر يجب أن يكون عدداً صحيحاً.')
    .min(1, 'الحد الأدنى لعدد العناصر هو 1.')
    .max(100, 'الحد الأقصى لعدد العناصر في الصفحة هو 100.')
    .default(20),
});

export type TrainingListQuery = z.infer<typeof trainingListQuerySchema>;

const ratingSchema = (labelAr: string) =>
  z
    .number({
      required_error: `لازم تقيّم ${labelAr} من 1 لـ5.`,
      invalid_type_error: `تقييم ${labelAr} لازم يكون رقم من 1 لـ5.`,
    })
    .int(`تقييم ${labelAr} لازم يكون رقم صحيح من 1 لـ5.`)
    .min(1, `تقييم ${labelAr} أقل حاجة 1.`)
    .max(5, `تقييم ${labelAr} أعلى حاجة 5.`);

export const createTrainingEvaluationSchema = z.object({
  overallRating: ratingSchema('الدورة عمومًا'),
  lecturerRating: ratingSchema('المحاضر'),
  contentRating: ratingSchema('المحتوى'),
  organizationRating: ratingSchema('التنظيم'),
  benefitRating: ratingSchema('الاستفادة'),
  notesAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(2000, 'ملاحظات التقييم طويلة جداً (الحد الأقصى 2000 حرف).')
      .nullable()
      .optional(),
  ),
});

export type CreateTrainingEvaluationInput = z.infer<
  typeof createTrainingEvaluationSchema
>;

export const trainingAttachmentFieldsSchema = z.object({
  kind: z.enum(TRAINING_ATTACHMENT_KIND_VALUES, {
    required_error: 'حدد نوع المرفق: صورة ولا تقرير ولا تحليل نتائج.',
    invalid_type_error: 'نوع المرفق غير صالح.',
  }),
});

const trainingOriginalFilenameSchema = z
  .string({ required_error: 'لازم اسم الملف يكون موجود.' })
  .trim()
  .min(1, 'لازم اسم الملف يكون موجود.')
  .max(255, 'اسم الملف طويل جداً (الحد الأقصى 255 حرف).');

const trainingByteSizeSchema = z
  .number({ required_error: 'لازم حجم الملف يكون معروف قبل الرفع.' })
  .int('حجم الملف غير صالح.')
  .positive('الملف المرفق فارغ ولا يحتوي على بيانات.')
  .max(
    TRAINING_DOCUMENT_MAX_MB * 1024 * 1024,
    `حجم الملف يتجاوز الحد الأقصى المسموح (${TRAINING_DOCUMENT_MAX_MB} ميجابايت للمستندات، و${TRAINING_PHOTO_MAX_MB} ميجابايت للصور).`,
  );

export const trainingDirectUploadIntentSchema = z.object({
  kind: trainingAttachmentFieldsSchema.shape.kind,
  originalFilename: trainingOriginalFilenameSchema,
  byteSize: trainingByteSizeSchema,
});

export type TrainingDirectUploadIntentInput = z.infer<
  typeof trainingDirectUploadIntentSchema
>;

export const trainingDirectUploadCompleteSchema = z.object({
  kind: trainingAttachmentFieldsSchema.shape.kind,
  storageKey: z
    .string({ required_error: 'بيانات إتمام الرفع المباشر ناقصة.' })
    .trim()
    .min(1, 'بيانات إتمام الرفع المباشر ناقصة.')
    .max(1024, 'بيانات إتمام الرفع المباشر غير صالحة.'),
  originalFilename: trainingOriginalFilenameSchema,
  byteSize: trainingByteSizeSchema,
});

export type TrainingDirectUploadCompleteInput = z.infer<
  typeof trainingDirectUploadCompleteSchema
>;

export interface TrainingDirectUploadIntentDto {
  uploadUrl: string;
  storageKey: string;
  fields: Record<string, string>;
  expiresAt: string;
}

export interface TrainingAttachmentDto {
  id: string;
  kind: TrainingAttachmentKind;
  originalFilename: string;
  fileFormat: TrainingAttachmentFormat;
  byteSize: number;
  uploadedAt: string;
  uploadedByNameAr: string | null;
  canDelete: boolean;
}

export interface TrainingEvaluationSummaryDto {
  evaluatorsCount: number;
  /** Averages per question key, null when nobody evaluated yet. */
  averages: Record<TrainingEvaluationQuestionKey, number | null>;
}

export interface TrainingCourseDto {
  id: string;
  titleAr: string;
  descriptionAr: string | null;
  lecturerNameAr: string;
  placeAr: string | null;
  startsAt: string;
  audience: TrainingAudience;
  scope: TrainingScope;
  targetFaculties: Array<{ facultyId: string; facultyNameAr: string }>;
  status: TrainingCourseStatus;
  externalFormUrl: string | null;
  extraLinkUrl: string | null;
  createdByNameAr: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  /** What the current actor may do with this course. */
  permissions: {
    canEdit: boolean;
    canPublish: boolean;
    canUnpublish: boolean;
    canDelete: boolean;
    canUploadAttachments: boolean;
    canEvaluate: boolean;
    /** Why evaluation is closed for this actor, when it is. */
    evaluateBlockedReasonAr: string | null;
  };
  evaluationSummary: TrainingEvaluationSummaryDto;
  /** The actor's own evaluation, when submitted. */
  myEvaluation: CreateTrainingEvaluationInput | null;
  attachments: TrainingAttachmentDto[];
}

export interface TrainingCourseListItemDto {
  id: string;
  titleAr: string;
  lecturerNameAr: string;
  placeAr: string | null;
  startsAt: string;
  audience: TrainingAudience;
  scope: TrainingScope;
  targetFacultyNamesAr: string[];
  status: TrainingCourseStatus;
  createdByNameAr: string | null;
  isMine: boolean;
  evaluatorsCount: number;
  overallAverage: number | null;
  attachmentsCount: number;
}

export interface TrainingListDto {
  courses: TrainingCourseListItemDto[];
  permissions: {
    canCreate: boolean;
    /** Faculties the actor may target (centre: all; faculty: own only). */
    targetableFaculties: Array<{ facultyId: string; facultyNameAr: string }>;
    canTargetUniversity: boolean;
  };
}
