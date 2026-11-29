import { z } from 'zod';
import {
  ALLOWED_MAX_FILE_SIZE_MB,
  MIN_FILE_SIZE_MB,
} from '../constants/arabic-labels.js';
import {
  ALLOWED_FILE_FORMAT_VALUES,
  EVENT_PRIORITIES,
  EVENT_PRIORITY_VALUES,
  EVENT_SCOPE_VALUES,
  EVENT_SCOPES,
  type EventScope,
} from '../enums/index.js';
import {
  booleanQueryParamSchema,
  emptyStringToNull,
  objectIdSchema,
  optionalNullableObjectIdSchema,
  paginationQuerySchema,
} from './common.schema.js';

const eventPriorityEnum = z.enum(EVENT_PRIORITY_VALUES, {
  errorMap: () => ({ message: 'مستوى الأولوية المختار غير صالح.' }),
});

const eventScopeEnum = z.enum(EVENT_SCOPE_VALUES, {
  errorMap: () => ({ message: 'نطاق الحدث المختار غير صالح.' }),
});

const allowedFormatEnum = z.enum(ALLOWED_FILE_FORMAT_VALUES, {
  errorMap: () => ({
    message: 'صيغة الملف غير مدعومة؛ الصيغ المعتمدة هي PDF وDOCX وXLSX فقط.',
  }),
});

export const standardRefSchema = z
  .object({
    standardId: objectIdSchema.optional(),
    standardCode: z.string().trim().max(40).optional(),
    criterionCode: z.string().trim().max(40).optional(),
    domainNameAr: z.string().trim().max(160).optional(),
  })
  .nullable()
  .optional();

function validateEventScopeTargets(
  scope: EventScope,
  targetFacultyId: string | null | undefined,
  targetProgramId: string | null | undefined,
  ctx: z.RefinementCtx,
): void {
  if (scope === EVENT_SCOPES.SINGLE_FACULTY) {
    if (!targetFacultyId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetFacultyId'],
        message: 'يجب تحديد الكلية المستهدفة عند اختيار نطاق «كلية بعينها».',
      });
    }
    if (targetProgramId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetProgramId'],
        message: 'لا يجوز تحديد برنامج أكاديمي لنطاق «كلية بعينها».',
      });
    }
    return;
  }

  if (scope === EVENT_SCOPES.SINGLE_PROGRAM) {
    if (!targetProgramId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetProgramId'],
        message:
          'يجب تحديد البرنامج الأكاديمي المستهدف عند اختيار نطاق «برنامج بعينه».',
      });
    }
    return;
  }

  if (targetFacultyId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetFacultyId'],
      message: 'لا يجوز تحديد كلية مفردة لنطاق عام.',
    });
  }
  if (targetProgramId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetProgramId'],
      message: 'لا يجوز تحديد برنامج مفرد لنطاق عام.',
    });
  }
}

const eventBaseFields = {
  titleAr: z
    .string({ required_error: 'عنوان الحدث مطلوب.' })
    .trim()
    .min(5, 'عنوان الحدث يجب أن لا يقل عن 5 أحرف.')
    .max(200, 'عنوان الحدث يجب ألا يتجاوز 200 حرف.'),
  documentCategoryAr: z
    .string({ required_error: 'تصنيف الوثيقة مطلوب.' })
    .trim()
    .min(2, 'تصنيف الوثيقة يجب أن لا يقل عن حرفين.')
    .max(100, 'تصنيف الوثيقة يجب ألا يتجاوز 100 حرف.'),
  descriptionAr: z
    .string({ required_error: 'وصف وتعليمات الحدث مطلوبة.' })
    .trim()
    .min(5, 'وصف الحدث يجب أن لا يقل عن 5 أحرف.')
    .max(4000, 'وصف الحدث يجب ألا يتجاوز 4000 حرف.'),
  dueDate: z.coerce.date({
    required_error: 'تاريخ الاستحقاق مطلوب.',
    invalid_type_error: 'صيغة تاريخ الاستحقاق غير صالحة.',
  }),
  priority: eventPriorityEnum.default(EVENT_PRIORITIES.NORMAL),
  scope: eventScopeEnum,
  targetFacultyId: optionalNullableObjectIdSchema.default(null),
  targetProgramId: optionalNullableObjectIdSchema.default(null),
  allowedFormats: z
    .array(allowedFormatEnum)
    .min(1, 'يجب تحديد صيغة ملف مسموحة واحدة على الأقل.')
    .default([...ALLOWED_FILE_FORMAT_VALUES]),
  maxFileSizeMb: z.coerce
    .number({ invalid_type_error: 'الحد الأقصى لحجم الملف يجب أن يكون رقماً.' })
    .int('الحد الأقصى لحجم الملف يجب أن يكون عدداً صحيحاً.')
    .min(MIN_FILE_SIZE_MB, 'الحد الأدنى لحجم الملف المسموح هو 1 ميجابايت.')
    .max(
      ALLOWED_MAX_FILE_SIZE_MB,
      'الحد الأقصى لحجم الملف المسموح في المنصة هو 25 ميجابايت.',
    )
    .default(ALLOWED_MAX_FILE_SIZE_MB),
  standardRef: standardRefSchema,
};

const eventBaseObjectSchema = z.object({
  ...eventBaseFields,
  isVisibleToUnits: z.boolean().default(false),
});

export const createEventSchema = eventBaseObjectSchema.superRefine(
  (data, ctx) => {
    validateEventScopeTargets(
      data.scope,
      data.targetFacultyId,
      data.targetProgramId,
      ctx,
    );
  },
);

export const updateEventSchema = z
  .object(eventBaseFields)
  .partial()
  .refine((payload) => Object.keys(payload).length > 0, {
    message: 'يجب إرسال حقل واحد على الأقل للتحديث.',
  })
  .superRefine((data, ctx) => {
    if (data.scope) {
      validateEventScopeTargets(
        data.scope,
        data.targetFacultyId,
        data.targetProgramId,
        ctx,
      );
    }
  });

export const updateEventVisibilitySchema = z.object({
  isVisibleToUnits: z.boolean({
    required_error: 'حالة الظهور مطلوبة.',
    invalid_type_error: 'حالة الظهور يجب أن تكون قيمة منطقية.',
  }),
});

export const updateEventClosureSchema = z.object({
  isClosed: z.boolean({
    required_error: 'حالة الإغلاق مطلوبة.',
    invalid_type_error: 'حالة الإغلاق يجب أن تكون قيمة منطقية.',
  }),
  reasonAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .min(2, 'سبب الإغلاق أو إعادة الفتح يجب أن لا يقل عن حرفين.')
      .max(1000, 'سبب الإغلاق أو إعادة الفتح يجب ألا يتجاوز 1000 حرف.')
      .nullable()
      .optional(),
  ),
});

export const eventListQuerySchema = paginationQuerySchema.extend({
  priority: eventPriorityEnum.optional(),
  isVisibleToUnits: booleanQueryParamSchema('حالة الظهور'),
  isClosed: booleanQueryParamSchema('حالة الإغلاق'),
  scope: eventScopeEnum.optional(),
  search: z.string().trim().max(120).optional(),
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type UpdateEventVisibilityInput = z.infer<
  typeof updateEventVisibilitySchema
>;
export type UpdateEventClosureInput = z.infer<typeof updateEventClosureSchema>;
export type EventListQuery = z.infer<typeof eventListQuerySchema>;
