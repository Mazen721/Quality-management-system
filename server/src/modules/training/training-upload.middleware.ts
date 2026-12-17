import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { API_ERROR_CODES, TRAINING_DOCUMENT_MAX_MB } from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

/** Training attachments: photos ≤10 MB, reports ≤25 MB (service-checked). */
const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: TRAINING_DOCUMENT_MAX_MB * 1024 * 1024,
    files: 1,
    fields: 5,
    fieldSize: 64 * 1024,
  },
}).single('file');

export const handleTrainingUpload: RequestHandler = (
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
            messageAr: 'يرجى إرفاق ملف أو صورة الدورة المطلوب رفعها.',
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
          messageAr:
            err.code === 'LIMIT_FILE_SIZE'
              ? `حجم الملف يتجاوز الحد الأقصى المسموح (${TRAINING_DOCUMENT_MAX_MB} ميجابايت للمستندات، و10 ميجابايت للصور).`
              : 'يرجى إرفاق ملف واحد فقط ضمن الحقل المخصص.',
        }),
      );
      return;
    }
    next(err);
  });
};
