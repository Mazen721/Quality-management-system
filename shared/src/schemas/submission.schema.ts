import { z } from 'zod';
import {
  EVENT_PRIORITY_VALUES,
  SUBMISSION_STATUS_VALUES,
  SUBMISSION_TARGET_TYPE_VALUES,
  type AllowedFileFormat,
  type EventPriority,
  type EventScope,
  type SubmissionNoteType,
  type SubmissionStatus,
  type SubmissionTargetType,
  type UserJobTitleAr,
  type UserRole,
} from '../enums/index.js';
import type { AllowedStatusAction } from '../permissions/submission-state-machine.js';
import {
  booleanQueryParamSchema,
  emptyStringToNull,
  objectIdSchema,
  optionalNoteTextSchema,
  paginationQuerySchema,
} from './common.schema.js';

const submissionStatusEnum = z.enum(SUBMISSION_STATUS_VALUES, {
  errorMap: () => ({ message: 'حالة التسليم المختارة غير صالحة.' }),
});

const submissionTargetTypeEnum = z.enum(SUBMISSION_TARGET_TYPE_VALUES, {
  errorMap: () => ({ message: 'نوع الجهة المستهدفة غير صالح.' }),
});

const eventPriorityEnum = z.enum(EVENT_PRIORITY_VALUES, {
  errorMap: () => ({ message: 'مستوى الأولوية المختار غير صالح.' }),
});

export const uploadVersionMetadataSchema = z.object({
  uploadNoteAr: optionalNoteTextSchema,
});

export const assignReviewerSchema = z.object({
  reviewerId: objectIdSchema,
  noteAr: optionalNoteTextSchema,
});

export const transitionSubmissionStatusSchema = z.object({
  toStatus: submissionStatusEnum,
  noteAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .min(2, 'الملاحظة التوضيحية يجب أن لا تقل عن حرفين.')
      .max(4000, 'الملاحظة التوضيحية يجب ألا تتجاوز 4000 حرف.')
      .nullable()
      .optional(),
  ),
  expectedCurrentStatus: submissionStatusEnum.optional(),
});

export const createSubmissionNoteSchema = z.object({
  contentAr: z
    .string({ required_error: 'نص الملاحظة مطلوب.' })
    .trim()
    .min(2, 'نص الملاحظة يجب أن لا يقل عن حرفين.')
    .max(4000, 'نص الملاحظة يجب ألا يتجاوز 4000 حرف.'),
  linkedVersionNumber: z.coerce
    .number({ invalid_type_error: 'رقم الإصدار المرتبط غير صالح.' })
    .int('رقم الإصدار المرتبط يجب أن يكون عدداً صحيحاً.')
    .min(1, 'رقم الإصدار المرتبط يجب أن يبدأ من 1.')
    .nullable()
    .optional(),
});

export const submissionListQuerySchema = paginationQuerySchema.extend({
  eventId: objectIdSchema.optional(),
  facultyId: objectIdSchema.optional(),
  programId: objectIdSchema.optional(),
  targetType: submissionTargetTypeEnum.optional(),
  status: submissionStatusEnum.optional(),
  // Multi-status filter as one comma-separated query value
  // (?statuses=UPLOADED_READY,UNDER_REVIEW,REVIEWED), used by the dashboard
  // KPI deep-links. Validated into a real SubmissionStatus array; when
  // present it takes precedence over the single `status` filter.
  statuses: z
    .string()
    .trim()
    .max(255)
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    )
    .pipe(
      z
        .array(submissionStatusEnum)
        .min(1, 'قائمة الحالات يجب أن تحتوي على حالة واحدة على الأقل.')
        .max(SUBMISSION_STATUS_VALUES.length),
    )
    .optional(),
  priority: eventPriorityEnum.optional(),
  isOverdue: booleanQueryParamSchema('التأخير'),
  requiresReviewerReassignment: booleanQueryParamSchema('إعادة التوجيه'),
  reviewBucket: z
    .enum(['pending', 'completed'], {
      errorMap: () => ({ message: 'تصنيف قائمة المراجعة غير صالح.' }),
    })
    .optional(),
  search: z.string().trim().max(120).optional(),
});

export type UploadVersionMetadataInput = z.infer<
  typeof uploadVersionMetadataSchema
>;
export type AssignReviewerInput = z.infer<typeof assignReviewerSchema>;
export type TransitionSubmissionStatusInput = z.infer<
  typeof transitionSubmissionStatusSchema
>;
export type CreateSubmissionNoteInput = z.infer<
  typeof createSubmissionNoteSchema
>;
export type SubmissionListQuery = z.infer<typeof submissionListQuerySchema>;

export interface SubmissionReviewerSummaryDto {
  id: string;
  fullNameAr: string;
  email: string;
  isActive: boolean;
}

export interface SubmissionEventSummaryDto {
  id: string;
  titleAr: string;
  documentCategoryAr: string;
  descriptionAr: string;
  dueDate: string;
  priority: EventPriority;
  scope: EventScope;
  allowedFormats: AllowedFileFormat[];
  maxFileSizeMb: number;
  isVisibleToUnits: boolean;
  isClosed: boolean;
}

export interface DocumentVersionDto {
  id: string;
  submissionId: string;
  versionNumber: number;
  originalFilename: string;
  fileFormat: AllowedFileFormat;
  mimeType: string;
  byteSize: number;
  sha256Checksum: string;
  uploadNoteAr: string | null;
  uploadedBy: {
    id: string;
    fullNameAr: string;
    jobTitleAr: string;
  };
  createdAt: string;
}

export interface SubmissionNoteDto {
  id: string;
  submissionId: string;
  noteType: SubmissionNoteType;
  eventSummaryAr: string;
  author: {
    id: string;
    fullNameAr: string;
    role: UserRole;
    jobTitleAr: UserJobTitleAr;
  };
  contentAr: string | null;
  linkedVersionNumber: number | null;
  fromStatus: SubmissionStatus | null;
  toStatus: SubmissionStatus | null;
  createdAt: string;
}

export interface SubmissionDto {
  id: string;
  eventId: string;
  event: SubmissionEventSummaryDto;
  targetType: SubmissionTargetType;
  facultyId: string;
  facultyNameAr: string;
  facultyCode: string;
  programId: string | null;
  programNameAr: string | null;
  programCode: string | null;
  status: SubmissionStatus;
  isOverdue: boolean;
  currentVersionNumber: number;
  currentVersionId: string | null;
  assignedReviewerId: string | null;
  assignedReviewer: SubmissionReviewerSummaryDto | null;
  previousReviewerId: string | null;
  previousReviewer: SubmissionReviewerSummaryDto | null;
  requiresReviewerReassignment: boolean;
  reviewedVersionNumber: number | null;
  reviewedByReviewerId: string | null;
  reviewedAt: string | null;
  finallyApprovedById: string | null;
  finallyApprovedAt: string | null;
  lastUploadedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionDetailDto extends SubmissionDto {
  versions: DocumentVersionDto[];
  notes: SubmissionNoteDto[];
  allowedActions: AllowedStatusAction[];
  canUploadVersion: boolean;
  canAssignReviewer: boolean;
  canAddConversationNote: boolean;
}
