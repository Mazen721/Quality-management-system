import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  API_ERROR_CODES,
  USER_ROLES,
  addChecklistItemSchema,
  checklistDirectUploadCompleteSchema,
  checklistDirectUploadIntentSchema,
  checklistFacultyIdParamSchema,
  checklistItemIdParamSchema,
  checklistItemScopeInputSchema,
  checklistSlotIdParamSchema,
  renameChecklistItemSchema,
  setChecklistItemDeadlineSchema,
  objectIdSchema,
  requestModificationSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { uploadRateLimiter } from '../../middlewares/rateLimiter.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { AppError } from '../../utils/app-error.js';
import {
  authorizeChecklistUpload,
  handleChecklistUpload,
} from './checklist-upload.middleware.js';
import { ChecklistController } from './checklist.controller.js';

const checklistVersionParamsSchema = z.object({
  slotId: objectIdSchema,
  versionNumber: z.coerce
    .number({ invalid_type_error: 'رقم الإصدار يجب أن يكون عدداً صحيحاً.' })
    .int('رقم الإصدار يجب أن يكون عدداً صحيحاً.')
    .min(1, 'رقم الإصدار يبدأ من 1.'),
});

const UPLOAD_ROLES = [
  USER_ROLES.CENTER_ADMIN,
  USER_ROLES.FACULTY_UNIT_DIRECTOR,
] as const;

const captureExpectedVersionId: RequestHandler = (req, res, next): void => {
  const body = req.body as Record<string, unknown> | undefined;
  const raw = body?.expectedVersionId ?? req.query?.expectedVersionId;
  if (raw === undefined || raw === null || raw === '') {
    next();
    return;
  }
  if (typeof raw !== 'string' || !/^[0-9a-fA-F]{24}$/.test(raw.trim())) {
    next(
      new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'رقم إصدار البند المرسل غير صالح.',
      }),
    );
    return;
  }
  res.locals['expectedVersionId'] = raw.trim();
  next();
};

export const checklistRouter = Router();

checklistRouter.use(authenticateJwt);

checklistRouter.get('/faculties', ChecklistController.home);

checklistRouter.get(
  '/faculties/:facultyId',
  validateRequest({ params: checklistFacultyIdParamSchema }),
  ChecklistController.facultyPage,
);

checklistRouter.post(
  '/slots/:slotId/upload',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: checklistSlotIdParamSchema }),
  authorizeChecklistUpload,
  handleChecklistUpload,
  ChecklistController.upload,
);

checklistRouter.post(
  '/slots/:slotId/direct-upload-intent',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: checklistSlotIdParamSchema }),
  authorizeChecklistUpload,
  validateRequest({ body: checklistDirectUploadIntentSchema }),
  ChecklistController.directUploadIntent,
);

checklistRouter.post(
  '/slots/:slotId/direct-upload-complete',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: checklistSlotIdParamSchema }),
  authorizeChecklistUpload,
  validateRequest({ body: checklistDirectUploadCompleteSchema }),
  ChecklistController.directUploadComplete,
);

checklistRouter.post(
  '/slots/:slotId/approve',
  captureExpectedVersionId,
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.approve,
);

checklistRouter.post(
  '/slots/:slotId/request-modification',
  captureExpectedVersionId,
  validateRequest({
    params: checklistSlotIdParamSchema,
    body: requestModificationSchema,
  }),
  ChecklistController.requestModification,
);

checklistRouter.get(
  '/slots/:slotId/versions',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.versions,
);

checklistRouter.get(
  '/slots/:slotId/versions/:versionNumber/file-url',
  validateRequest({ params: checklistVersionParamsSchema }),
  ChecklistController.versionFileUrl,
);

checklistRouter.get(
  '/slots/:slotId/versions/:versionNumber/file',
  validateRequest({ params: checklistVersionParamsSchema }),
  ChecklistController.downloadVersion,
);

checklistRouter.get(
  '/slots/:slotId/file-url',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.fileUrl,
);

checklistRouter.get(
  '/slots/:slotId/file',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.download,
);

// Centre edits checklist items: add / rename / remove / restore, each
// for one faculty or all faculties (role enforced in the service).
checklistRouter.post(
  '/faculties/:facultyId/items',
  validateRequest({
    params: checklistFacultyIdParamSchema,
    body: addChecklistItemSchema,
  }),
  ChecklistController.addItem,
);

checklistRouter.patch(
  '/items/:itemId',
  validateRequest({
    params: checklistItemIdParamSchema,
    body: renameChecklistItemSchema,
  }),
  ChecklistController.renameItem,
);

checklistRouter.post(
  '/items/:itemId/remove',
  validateRequest({
    params: checklistItemIdParamSchema,
    body: checklistItemScopeInputSchema,
  }),
  ChecklistController.removeItem,
);

checklistRouter.patch(
  '/items/:itemId/deadline',
  validateRequest({
    params: checklistItemIdParamSchema,
    body: setChecklistItemDeadlineSchema,
  }),
  ChecklistController.setItemDeadline,
);

checklistRouter.post(
  '/items/:itemId/restore',
  validateRequest({
    params: checklistItemIdParamSchema,
    body: checklistItemScopeInputSchema,
  }),
  ChecklistController.restoreItem,
);

// Extras downloads: professional report (PDF/Excel) + all-files ZIP.
checklistRouter.get(
  '/faculties/:facultyId/report.pdf',
  validateRequest({ params: checklistFacultyIdParamSchema }),
  ChecklistController.reportPdf,
);

checklistRouter.get(
  '/faculties/:facultyId/report.xlsx',
  validateRequest({ params: checklistFacultyIdParamSchema }),
  ChecklistController.reportExcel,
);

checklistRouter.get(
  '/faculties/:facultyId/files.zip',
  validateRequest({ params: checklistFacultyIdParamSchema }),
  ChecklistController.filesZip,
);
