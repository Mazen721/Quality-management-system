import { z } from 'zod';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const PASSWORD_HAS_LETTER_REGEX = /[A-Za-z\u0600-\u06FF]/;
const PASSWORD_HAS_DIGIT_REGEX = /\d/;

export const objectIdSchema = z
  .string({ required_error: 'المعرف مطلوب.' })
  .trim()
  .regex(OBJECT_ID_REGEX, 'المعرف المرسل غير صالح.');

export const idParamSchema = z.object({
  id: objectIdSchema,
});

export const optionalNullableObjectIdSchema = z
  .union([objectIdSchema, z.null()])
  .optional();

export const institutionalEmailSchema = z
  .string({ required_error: 'البريد الإلكتروني مطلوب.' })
  .trim()
  .toLowerCase()
  .email('يرجى إدخال بريد إلكتروني مؤسسي صحيح.');

export const passwordPolicySchema = z
  .string({ required_error: 'كلمة المرور مطلوبة.' })
  .min(8, 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.')
  .max(128, 'يجب ألا تتجاوز كلمة المرور 128 حرفاً.')
  .refine((val) => PASSWORD_HAS_LETTER_REGEX.test(val), {
    message: 'يجب أن تحتوي كلمة المرور على حرف واحد على الأقل.',
  })
  .refine((val) => PASSWORD_HAS_DIGIT_REGEX.test(val), {
    message: 'يجب أن تحتوي كلمة المرور على رقم واحد على الأقل.',
  });

export function emptyStringToNull(input: unknown): unknown {
  if (typeof input === 'string' && input.trim() === '') {
    return null;
  }
  return input;
}

export function emptyStringToUndefined(input: unknown): unknown {
  if (typeof input === 'string' && input.trim() === '') {
    return undefined;
  }
  return input;
}

export const optionalNoteTextSchema = z.preprocess(
  emptyStringToNull,
  z
    .string()
    .trim()
    .min(2, 'يجب أن تحتوي الملاحظة على حرفين على الأقل.')
    .max(2000, 'يجب ألا تتجاوز الملاحظة 2000 حرف.')
    .nullable()
    .optional(),
);

export const paginationQuerySchema = z.object({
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

export function booleanQueryParamSchema(fieldLabelAr: string) {
  return z.preprocess((val) => {
    if (val === 'true' || val === true) return true;
    if (val === 'false' || val === false) return false;
    return val;
  }, z.boolean({ invalid_type_error: `قيمة ${fieldLabelAr} غير صالحة.` }).optional());
}
