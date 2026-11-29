import { z } from 'zod';
import { type UserJobTitleAr, type UserRole } from '../enums/index.js';
import {
  institutionalEmailSchema,
  passwordPolicySchema,
} from './common.schema.js';

export const loginSchema = z.object({
  email: institutionalEmailSchema,
  password: z
    .string({ required_error: 'كلمة المرور مطلوبة.' })
    .min(1, 'كلمة المرور مطلوبة.'),
});

export const demoLoginSchema = z.object({
  email: institutionalEmailSchema,
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'كلمة المرور الحالية مطلوبة.' })
    .min(1, 'كلمة المرور الحالية مطلوبة.'),
  newPassword: passwordPolicySchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type DemoLoginInput = z.infer<typeof demoLoginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export interface AuthFacultySummaryDto {
  id: string;
  nameAr: string;
  code: string;
}

export interface AuthUserDto {
  id: string;
  fullNameAr: string;
  email: string;
  role: UserRole;
  jobTitleAr: UserJobTitleAr;
  facultyId: string | null;
  faculty: AuthFacultySummaryDto | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface DemoAccountDto {
  role: UserRole;
  jobTitleAr: UserJobTitleAr;
  fullNameAr: string;
  email: string;
  facultyNameAr: string | null;
}

export interface LoginResponseDto {
  accessToken: string;
  user: AuthUserDto;
}
