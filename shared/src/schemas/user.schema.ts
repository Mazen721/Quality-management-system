import { z } from 'zod';
import {
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_VALUES,
  USER_ROLES,
  type UserJobTitleAr,
  type UserRole,
} from '../enums/index.js';
import type { AuthFacultySummaryDto } from './auth.schema.js';
import { isJobTitleValidForRole } from '../permissions/rbac.js';
import {
  booleanQueryParamSchema,
  institutionalEmailSchema,
  objectIdSchema,
  optionalNullableObjectIdSchema,
  paginationQuerySchema,
  passwordPolicySchema,
} from './common.schema.js';

const userRoleEnum = z.enum(USER_ROLE_VALUES, {
  errorMap: () => ({ message: 'الدور الوظيفي المختار غير صالح.' }),
});

const userJobTitleEnum = z.enum(USER_JOB_TITLE_AR_VALUES, {
  errorMap: () => ({ message: 'المسمى الوظيفي العربي المختار غير صالح.' }),
});

export const createUserSchema = z
  .object({
    fullNameAr: z
      .string({ required_error: 'الاسم الكامل باللغة العربية مطلوب.' })
      .trim()
      .min(3, 'الاسم الكامل يجب أن لا يقل عن 3 أحرف.')
      .max(120, 'الاسم الكامل يجب ألا يتجاوز 120 حرفاً.'),
    email: institutionalEmailSchema,
    password: passwordPolicySchema,
    role: userRoleEnum,
    jobTitleAr: userJobTitleEnum,
    facultyId: optionalNullableObjectIdSchema.default(null),
  })
  .superRefine((data, ctx) => {
    if (!isJobTitleValidForRole(data.role, data.jobTitleAr)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jobTitleAr'],
        message: 'المسمى الوظيفي لا يتوافق مع الدور الوظيفي المختار.',
      });
    }

    const isDirector = data.role === USER_ROLES.FACULTY_UNIT_DIRECTOR;
    if (isDirector && !data.facultyId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['facultyId'],
        message: 'يجب تعيين كلية نشطة لحساب مدير وحدة الجودة بالكلية.',
      });
    }

    if (!isDirector && data.facultyId !== null && data.facultyId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['facultyId'],
        message: 'لا يجوز ربط هذا الدور الوظيفي بكلية محددة.',
      });
    }
  });

export const updateUserSchema = z
  .object({
    fullNameAr: z
      .string()
      .trim()
      .min(3, 'الاسم الكامل يجب أن لا يقل عن 3 أحرف.')
      .max(120, 'الاسم الكامل يجب ألا يتجاوز 120 حرفاً.')
      .optional(),
    role: userRoleEnum.optional(),
    jobTitleAr: userJobTitleEnum.optional(),
    facultyId: optionalNullableObjectIdSchema,
  })
  .refine((payload) => Object.keys(payload).length > 0, {
    message: 'يجب إرسال حقل واحد على الأقل للتحديث.',
  })
  .superRefine((data, ctx) => {
    if (data.role && data.jobTitleAr) {
      if (!isJobTitleValidForRole(data.role, data.jobTitleAr)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['jobTitleAr'],
          message: 'المسمى الوظيفي لا يتوافق مع الدور الوظيفي المختار.',
        });
      }
    }

    if (data.role) {
      const isDirector = data.role === USER_ROLES.FACULTY_UNIT_DIRECTOR;
      if (isDirector && !data.facultyId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['facultyId'],
          message: 'يجب تعيين كلية نشطة لحساب مدير وحدة الجودة بالكلية.',
        });
      }
      if (!isDirector && data.facultyId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['facultyId'],
          message: 'لا يجوز ربط هذا الدور الوظيفي بكلية محددة.',
        });
      }
    }
  });

export const updateUserStatusSchema = z.object({
  isActive: z.boolean({
    required_error: 'حالة تفعيل الحساب مطلوبة.',
    invalid_type_error: 'حالة تفعيل الحساب يجب أن تكون قيمة منطقية.',
  }),
});

export const resetUserPasswordSchema = z.object({
  newPassword: passwordPolicySchema,
});

export const userListQuerySchema = paginationQuerySchema.extend({
  role: userRoleEnum.optional(),
  facultyId: objectIdSchema.optional(),
  isActive: booleanQueryParamSchema('حالة التفعيل'),
  search: z.string().trim().max(120).optional(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
export type ResetUserPasswordInput = z.infer<typeof resetUserPasswordSchema>;
export type UserListQuery = z.infer<typeof userListQuerySchema>;

export interface UserDto {
  id: string;
  fullNameAr: string;
  email: string;
  role: UserRole;
  jobTitleAr: UserJobTitleAr;
  facultyId: string | null;
  faculty: AuthFacultySummaryDto | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
