import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { API_ERROR_CODES, CHECKLIST_VIDEO_MAX_MB } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { authorizeChecklistSlotUpload } from './checklist.service.js';

/**
 * Checklist uploads: documents are capped at 25 MB by the service validator;
 * the multer ceiling is the video limit so MP4 evacuation videos fit.
 * Files land in the OS temp directory and are streamed + deleted by the
 * controller, never buffered in memory.
 */
const uploadSingle = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const rawExt = path.extname(file.originalname);
      const safeExt = /^\.[A-Za-z0-9]{1,10}$/.test(rawExt) ? rawExt : '';
      cb(null, `qms-checklist-${randomUUID()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: CHECKLIST_VIDEO_MAX_MB * 1024 * 1024,
    files: 1,
    fields: 5,
    fieldSize: 64 * 1024,
  },
}).single('file');

/** Reject reviewers / other faculty before multer parses the upload body. */
export const authorizeChecklistUpload: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  void (async () => {
    try {
      const actor = getAuthenticatedActor(req);
      await authorizeChecklistSlotUpload(actor, String(req.params.slotId));
      next();
    } catch (err) {
      next(err);
    }
  })();
};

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
