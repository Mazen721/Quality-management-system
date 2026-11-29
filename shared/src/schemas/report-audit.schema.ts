import { z } from 'zod';
import {
  EVENT_PRIORITY_VALUES,
  POLYMORPHIC_ENTITY_TYPE_VALUES,
  SUBMISSION_STATUS_VALUES,
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_VALUES,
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
  fromDate: z.coerce
    .date({ invalid_type_error: 'صيغة تاريخ البداية غير صالحة.' })
    .optional(),
  toDate: z.coerce
    .date({ invalid_type_error: 'صيغة تاريخ النهاية غير صالحة.' })
    .optional(),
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
  fromDate: z.coerce
    .date({ invalid_type_error: 'صيغة تاريخ البداية غير صالحة.' })
    .optional(),
  toDate: z.coerce
    .date({ invalid_type_error: 'صيغة تاريخ النهاية غير صالحة.' })
    .optional(),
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
