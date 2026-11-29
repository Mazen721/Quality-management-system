import { z } from 'zod';
import {
  booleanQueryParamSchema,
  emptyStringToNull,
  objectIdSchema,
  paginationQuerySchema,
} from './common.schema.js';

const CODE_REGEX = /^[A-Z0-9-]+$/;

export const createFacultySchema = z.object({
  nameAr: z
    .string({ required_error: 'اسم الكلية باللغة العربية مطلوب.' })
    .trim()
    .min(3, 'اسم الكلية يجب أن لا يقل عن 3 أحرف.')
    .max(150, 'اسم الكلية يجب ألا يتجاوز 150 حرفاً.'),
  code: z
    .string({ required_error: 'الرمز التعريفي للكلية مطلوب.' })
    .trim()
    .toUpperCase()
    .min(2, 'الرمز التعريفي للكلية يجب أن لا يقل عن حرفين.')
    .max(20, 'الرمز التعريفي للكلية يجب ألا يتجاوز 20 حرفاً.')
    .regex(
      CODE_REGEX,
      'الرمز التعريفي يجب أن يتكون من أحرف إنجليزية كبيرة وأرقام وشرطة فقط.',
    ),
  descriptionAr: z.preprocess(
    emptyStringToNull,
    z
      .string()
      .trim()
      .max(500, 'وصف الكلية يجب ألا يتجاوز 500 حرف.')
      .nullable()
      .optional(),
  ),
});

export const updateFacultySchema = createFacultySchema
  .partial()
  .extend({
    isActive: z.boolean().optional(),
  })
  .refine((payload) => Object.keys(payload).length > 0, {
    message: 'يجب إرسال حقل واحد على الأقل للتحديث.',
  });

export const facultyListQuerySchema = paginationQuerySchema.extend({
  isActive: booleanQueryParamSchema('حالة التفعيل'),
  search: z.string().trim().max(120).optional(),
});

export const createProgramSchema = z.object({
  facultyId: objectIdSchema,
  nameAr: z
    .string({ required_error: 'اسم البرنامج الأكاديمي مطلوب.' })
    .trim()
    .min(3, 'اسم البرنامج يجب أن لا يقل عن 3 أحرف.')
    .max(160, 'اسم البرنامج يجب ألا يتجاوز 160 حرفاً.'),
  code: z
    .string({ required_error: 'الرمز التعريفي للبرنامج مطلوب.' })
    .trim()
    .toUpperCase()
    .min(2, 'الرمز التعريفي للبرنامج يجب أن لا يقل عن حرفين.')
    .max(30, 'الرمز التعريفي للبرنامج يجب ألا يتجاوز 30 حرفاً.')
    .regex(
      CODE_REGEX,
      'الرمز التعريفي يجب أن يتكون من أحرف إنجليزية كبيرة وأرقام وشرطة فقط.',
    ),
  degreeTypeAr: z
    .string()
    .trim()
    .min(2, 'نوع الدرجة العلمية يجب أن لا يقل عن حرفين.')
    .max(60, 'نوع الدرجة العلمية يجب ألا يتجاوز 60 حرفاً.')
    .default('بكالوريوس'),
});

export const updateProgramSchema = createProgramSchema
  .omit({ facultyId: true })
  .partial()
  .extend({
    isActive: z.boolean().optional(),
  })
  .refine((payload) => Object.keys(payload).length > 0, {
    message: 'يجب إرسال حقل واحد على الأقل للتحديث.',
  });

export const programListQuerySchema = paginationQuerySchema.extend({
  facultyId: objectIdSchema.optional(),
  isActive: booleanQueryParamSchema('حالة التفعيل'),
  search: z.string().trim().max(120).optional(),
});

export type CreateFacultyInput = z.infer<typeof createFacultySchema>;
export type UpdateFacultyInput = z.infer<typeof updateFacultySchema>;
export type FacultyListQuery = z.infer<typeof facultyListQuerySchema>;
export type CreateProgramInput = z.infer<typeof createProgramSchema>;
export type UpdateProgramInput = z.infer<typeof updateProgramSchema>;
export type ProgramListQuery = z.infer<typeof programListQuerySchema>;

export interface FacultyDto {
  id: string;
  nameAr: string;
  code: string;
  descriptionAr: string | null;
  isActive: boolean;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramFacultySummaryDto {
  id: string;
  nameAr: string;
  code: string;
  isActive: boolean;
}

export interface ProgramDto {
  id: string;
  facultyId: string;
  faculty: ProgramFacultySummaryDto | null;
  nameAr: string;
  code: string;
  degreeTypeAr: string;
  isActive: boolean;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}
