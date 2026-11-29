import { z } from 'zod';
import {
  EVENT_PRIORITY_VALUES,
  POLYMORPHIC_ENTITY_TYPE_VALUES,
  SUBMISSION_STATUS_VALUES,
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_VALUES,
  type EmailDeliveryStatus,
  type EventPriority,
  type EventScope,
  type NotificationType,
  type PolymorphicEntityType,
  type SubmissionNoteType,
  type SubmissionStatus,
  type SubmissionTargetType,
  type UserRole,
} from '../enums/index.js';
import {
  booleanQueryParamSchema,
  emptyStringToUndefined,
  objectIdSchema,
  paginationQuerySchema,
} from './common.schema.js';

export const dashboardVisibilityQuerySchema = z.object({
  visibilityMode: z
    .enum(['published', 'staged'], {
      errorMap: () => ({
        message: 'وضع العرض يجب أن يكون «published» أو «staged» فقط.',
      }),
    })
    .default('published'),
});

export const facultyDashboardParamsSchema = z.object({
  facultyId: objectIdSchema,
});

export const programDashboardParamsSchema = z.object({
  programId: objectIdSchema,
});

export const reportFilterQuerySchema = z.object({
  level: z
    .enum(['UNIVERSITY', 'FACULTY', 'PROGRAM'], {
      errorMap: () => ({
        message: 'مستوى التقرير يجب أن يكون الجامعة أو الكلية أو البرنامج.',
      }),
    })
    .optional(),
  facultyId: objectIdSchema.optional(),
  programId: objectIdSchema.optional(),
  eventId: objectIdSchema.optional(),
  documentCategoryAr: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(100).optional(),
  ),
  status: z
    .enum(SUBMISSION_STATUS_VALUES, {
      errorMap: () => ({ message: 'حالة التسليم في التصفية غير صالحة.' }),
    })
    .optional(),
  priority: z
    .enum(EVENT_PRIORITY_VALUES, {
      errorMap: () => ({ message: 'الأولوية في التصفية غير صالحة.' }),
    })
    .optional(),
  fromDate: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .date({ invalid_type_error: 'صيغة تاريخ البداية غير صالحة.' })
      .optional(),
  ),
  toDate: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .date({ invalid_type_error: 'صيغة تاريخ النهاية غير صالحة.' })
      .optional(),
  ),
});

export const auditLogListQuerySchema = paginationQuerySchema.extend({
  actorId: objectIdSchema.optional(),
  actorSearch: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(120).optional(),
  ),
  actorRole: z
    .enum([...USER_ROLE_VALUES, 'ANONYMOUS'], {
      errorMap: () => ({ message: 'دور المنفذ في التصفية غير صالح.' }),
    })
    .optional(),
  actorJobTitleAr: z
    .enum(USER_JOB_TITLE_AR_VALUES, {
      errorMap: () => ({ message: 'المسمى الوظيفي في التصفية غير صالح.' }),
    })
    .optional(),
  action: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(80).optional(),
  ),
  entityType: z
    .enum(POLYMORPHIC_ENTITY_TYPE_VALUES, {
      errorMap: () => ({ message: 'نوع الكيان المستهدف غير صالح.' }),
    })
    .optional(),
  entityId: z.preprocess(
    emptyStringToUndefined,
    z.string().trim().max(80).optional(),
  ),
  facultyId: objectIdSchema.optional(),
  fromDate: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .date({ invalid_type_error: 'صيغة تاريخ البداية غير صالحة.' })
      .optional(),
  ),
  toDate: z.preprocess(
    emptyStringToUndefined,
    z.coerce
      .date({ invalid_type_error: 'صيغة تاريخ النهاية غير صالحة.' })
      .optional(),
  ),
});

export const auditExportFormatParamSchema = z.object({
  format: z.enum(['excel', 'pdf'], {
    errorMap: () => ({
      message: 'صيغة تصدير سجل التدقيق يجب أن تكون excel أو pdf فقط.',
    }),
  }),
});

export const notificationsListQuerySchema = paginationQuerySchema.extend({
  unreadOnly: booleanQueryParamSchema('الإشعارات غير المقروءة'),
});

export type DashboardVisibilityMode = 'published' | 'staged';

export type DashboardVisibilityQuery = z.infer<
  typeof dashboardVisibilityQuerySchema
>;
export type ReportFilterQuery = z.infer<typeof reportFilterQuerySchema>;
export type AuditLogListQuery = z.infer<typeof auditLogListQuerySchema>;
export type AuditExportFormatParam = z.infer<
  typeof auditExportFormatParamSchema
>;
export type NotificationsListQuery = z.infer<
  typeof notificationsListQuerySchema
>;

export interface DashboardSummaryCountsDto {
  totalSlots: number;
  activeSlots: number;
  requiredCount: number;
  uploadedReadyCount: number;
  underReviewCount: number;
  reviewedCount: number;
  needsModificationCount: number;
  rejectedCount: number;
  cancelledCount: number;
  finallyApprovedCount: number;
  overdueCount: number;
  completionRate: number;
}

export interface DashboardSpotlightEventDto {
  id: string;
  titleAr: string;
  documentCategoryAr: string;
  dueDate: string;
  priority: EventPriority;
  scope: EventScope;
  isVisibleToUnits: boolean;
  isClosed: boolean;
  isOverdue: boolean;
  totalSlots: number;
  finallyApprovedCount: number;
  overdueCount: number;
  completionRate: number;
}

export interface FacultyComparisonRowDto {
  facultyId: string;
  nameAr: string;
  code: string;
  isActive: boolean;
  totalSlots: number;
  activeSlots: number;
  uploadedOrInReview: number;
  bottlenecksCount: number;
  finallyApprovedCount: number;
  overdueCount: number;
  completionRate: number;
}

export interface UniversityDashboardDto {
  visibilityMode: DashboardVisibilityMode;
  summary: DashboardSummaryCountsDto;
  urgentOverdueEvents: DashboardSpotlightEventDto[];
  facultyComparison: FacultyComparisonRowDto[];
}

export interface ProgramComparisonRowDto {
  programId: string;
  nameAr: string;
  code: string;
  degreeTypeAr: string;
  isActive: boolean;
  totalSlots: number;
  activeSlots: number;
  uploadedOrInReview: number;
  bottlenecksCount: number;
  finallyApprovedCount: number;
  overdueCount: number;
  readinessScore: number;
}

export interface DashboardPendingSubmissionDto {
  submissionId: string;
  eventId: string;
  eventTitleAr: string;
  documentCategoryAr: string;
  targetType: SubmissionTargetType;
  programId: string | null;
  programNameAr: string | null;
  status: SubmissionStatus;
  priority: EventPriority;
  dueDate: string;
  isOverdue: boolean;
  currentVersionNumber: number;
  updatedAt: string;
}

export interface DashboardRecentNoteDto {
  id: string;
  submissionId: string;
  eventId: string;
  eventTitleAr: string;
  targetType: SubmissionTargetType;
  programNameAr: string | null;
  noteType: SubmissionNoteType;
  eventSummaryAr: string;
  contentAr: string | null;
  authorNameAr: string;
  authorJobTitleAr: string;
  fromStatus: SubmissionStatus | null;
  toStatus: SubmissionStatus | null;
  createdAt: string;
}

export interface FacultyDashboardDto {
  visibilityMode: DashboardVisibilityMode;
  faculty: {
    id: string;
    nameAr: string;
    code: string;
    isActive: boolean;
  };
  combinedSummary: DashboardSummaryCountsDto;
  facultyLevelSummary: DashboardSummaryCountsDto;
  programLevelSummary: DashboardSummaryCountsDto;
  programComparison: ProgramComparisonRowDto[];
  pendingActionItems: DashboardPendingSubmissionDto[];
  recentNotes: DashboardRecentNoteDto[];
}

export interface ProgramDocumentMatrixRowDto {
  submissionId: string;
  eventId: string;
  eventTitleAr: string;
  documentCategoryAr: string;
  priority: EventPriority;
  dueDate: string;
  isVisibleToUnits: boolean;
  isClosed: boolean;
  isOverdue: boolean;
  status: SubmissionStatus;
  currentVersionNumber: number;
  lastUploadedAt: string | null;
  reviewedAt: string | null;
  finallyApprovedAt: string | null;
  requiresReviewerReassignment: boolean;
  assignedReviewer: {
    id: string;
    fullNameAr: string;
    isActive: boolean;
  } | null;
}

export interface ProgramDashboardDto {
  visibilityMode: DashboardVisibilityMode;
  program: {
    id: string;
    facultyId: string;
    facultyNameAr: string;
    facultyCode: string;
    nameAr: string;
    code: string;
    degreeTypeAr: string;
    isActive: boolean;
  };
  readinessScore: number;
  summary: DashboardSummaryCountsDto;
  documentMatrix: ProgramDocumentMatrixRowDto[];
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorNameAr: string;
  actorRole: UserRole | 'ANONYMOUS';
  actorJobTitleAr: string;
  action: string;
  summaryAr: string;
  entityType: PolymorphicEntityType;
  entityId: string;
  facultyId: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  recipientUserId: string;
  type: NotificationType;
  titleAr: string;
  bodyAr: string;
  entityType: PolymorphicEntityType;
  entityId: string;
  eventId: string | null;
  submissionId: string | null;
  actionPath: string;
  isRead: boolean;
  readAt: string | null;
  emailStatus: EmailDeliveryStatus;
  emailError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationsListDto {
  items: NotificationDto[];
  unreadCount: number;
}

export interface MarkNotificationReadDto {
  notification: NotificationDto;
  unreadCount: number;
}

export interface MarkAllNotificationsReadDto {
  modifiedCount: number;
  unreadCount: number;
}
