import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { ALLOWED_MAX_FILE_SIZE_MB, API_ERROR_CODES } from '@qms/shared';
import { AppError } from '../utils/app-error.js';

const MAX_BYTES = ALLOWED_MAX_FILE_SIZE_MB * 1024 * 1024;

const MAX_TEXT_FIELD_BYTES = 64 * 1024;

const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_BYTES,
    files: 1,
    fields: 5,
    fieldSize: MAX_TEXT_FIELD_BYTES,
  },
}).single('file');

function resolveMulterErrorMessageAr(code: multer.ErrorCode): string {
  switch (code) {
    case 'LIMIT_FILE_SIZE':
      return `حجم الملف يتجاوز الحد الأقصى المسموح في المنصة (${ALLOWED_MAX_FILE_SIZE_MB} ميجابايت).`;
    case 'LIMIT_FIELD_VALUE':
      return 'حجم الحقول النصية المرفقة يتجاوز الحد المسموح.';
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_UNEXPECTED_FILE':
      return 'يرجى إرفاق ملف واحد فقط ضمن الحقل المخصص.';
    default:
      return 'تعذر معالجة الملف المرفق؛ تأكد من إرسال ملف واحد صالح.';
  }
}

export const handleSingleDocumentUpload: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  uploadSingle(req, res, (err: unknown) => {
    if (!err) {
      if (!req.file) {
        next(
          new AppError({
            statusCode: 400,
            code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
            messageAr: 'يرجى إرفاق ملف الوثيقة المطلوب رفعه.',
          }),
        );
        return;
      }
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      next(
        new AppError({
          statusCode: 400,
          code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
          messageAr: resolveMulterErrorMessageAr(err.code),
        }),
      );
      return;
    }

    next(err);
  });
};
