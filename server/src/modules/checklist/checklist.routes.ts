import { Router } from 'express';
import {
  checklistDirectUploadCompleteSchema,
  checklistDirectUploadIntentSchema,
  checklistFacultyIdParamSchema,
  checklistSlotIdParamSchema,
  requestModificationSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { handleChecklistUpload } from './checklist-upload.middleware.js';
import { ChecklistController } from './checklist.controller.js';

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
  validateRequest({ params: checklistSlotIdParamSchema }),
  handleChecklistUpload,
  ChecklistController.upload,
);

checklistRouter.post(
  '/slots/:slotId/direct-upload-intent',
  validateRequest({
    params: checklistSlotIdParamSchema,
    body: checklistDirectUploadIntentSchema,
  }),
  ChecklistController.directUploadIntent,
);

checklistRouter.post(
  '/slots/:slotId/direct-upload-complete',
  validateRequest({
    params: checklistSlotIdParamSchema,
    body: checklistDirectUploadCompleteSchema,
  }),
  ChecklistController.directUploadComplete,
);

checklistRouter.post(
  '/slots/:slotId/approve',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.approve,
);

checklistRouter.post(
  '/slots/:slotId/request-modification',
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
  '/slots/:slotId/file-url',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.fileUrl,
);

checklistRouter.get(
  '/slots/:slotId/file',
  validateRequest({ params: checklistSlotIdParamSchema }),
  ChecklistController.download,
);
