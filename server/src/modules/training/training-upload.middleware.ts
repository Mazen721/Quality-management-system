import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { API_ERROR_CODES, TRAINING_DOCUMENT_MAX_MB } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { authorizeTrainingCourseUpload } from './training.service.js';

/** Training attachments: photos ≤10 MB, reports ≤25 MB (service-checked). */
const uploadSingle = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const rawExt = path.extname(file.originalname);
      const safeExt = /^\.[A-Za-z0-9]{1,10}$/.test(rawExt) ? rawExt : '';
      cb(null, `qms-training-${randomUUID()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: TRAINING_DOCUMENT_MAX_MB * 1024 * 1024,
    files: 1,
    fields: 5,
    fieldSize: 64 * 1024,
  },
}).single('file');

/** Reject non-managers before multer parses the upload body. */
export const authorizeTrainingUpload: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  void (async () => {
    try {
      const actor = getAuthenticatedActor(req);
      await authorizeTrainingCourseUpload(actor, String(req.params.courseId));
      next();
    } catch (err) {
      next(err);
    }
  })();
};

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
