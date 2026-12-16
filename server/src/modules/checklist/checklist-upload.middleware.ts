import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { API_ERROR_CODES, CHECKLIST_VIDEO_MAX_MB } from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

/**
 * Checklist uploads: documents are capped at 25 MB by the service validator;
 * the multer ceiling is the video limit so MP4 evacuation videos fit.
 */
const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: CHECKLIST_VIDEO_MAX_MB * 1024 * 1024,
    files: 1,
    fields: 5,
    fieldSize: 64 * 1024,
  },
}).single('file');

export const handleChecklistUpload: RequestHandler = (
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
            messageAr: 'يرجى إرفاق ملف البند المطلوب رفعه.',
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
              ? `حجم الملف يتجاوز الحد الأقصى المسموح (${CHECKLIST_VIDEO_MAX_MB} ميجابايت للفيديو، و25 ميجابايت للمستندات).`
              : 'يرجى إرفاق ملف واحد فقط ضمن الحقل المخصص.',
        }),
      );
      return;
    }
    next(err);
  });
};
