import { Router } from 'express';
import {
  USER_ROLES,
  createTrainingCourseSchema,
  createTrainingEvaluationSchema,
  trainingAttachmentIdParamSchema,
  trainingCourseIdParamSchema,
  trainingDirectUploadCompleteSchema,
  trainingDirectUploadIntentSchema,
  trainingListQuerySchema,
  updateTrainingCourseSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { uploadRateLimiter } from '../../middlewares/rateLimiter.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  authorizeTrainingUpload,
  handleTrainingUpload,
} from './training-upload.middleware.js';
import { TrainingController } from './training.controller.js';

const UPLOAD_ROLES = [
  USER_ROLES.CENTER_ADMIN,
  USER_ROLES.FACULTY_UNIT_DIRECTOR,
] as const;

export const trainingRouter = Router();

trainingRouter.use(authenticateJwt);

trainingRouter.get(
  '/courses',
  validateRequest({ query: trainingListQuerySchema }),
  TrainingController.list,
);

trainingRouter.post(
  '/courses',
  validateRequest({ body: createTrainingCourseSchema }),
  TrainingController.create,
);

trainingRouter.get(
  '/courses/:courseId',
  validateRequest({ params: trainingCourseIdParamSchema }),
  TrainingController.get,
);

trainingRouter.patch(
  '/courses/:courseId',
  validateRequest({
    params: trainingCourseIdParamSchema,
    body: updateTrainingCourseSchema,
  }),
  TrainingController.update,
);

trainingRouter.delete(
  '/courses/:courseId',
  validateRequest({ params: trainingCourseIdParamSchema }),
  TrainingController.remove,
);

trainingRouter.post(
  '/courses/:courseId/publish',
  validateRequest({ params: trainingCourseIdParamSchema }),
  TrainingController.publish,
);

trainingRouter.post(
  '/courses/:courseId/unpublish',
  validateRequest({ params: trainingCourseIdParamSchema }),
  TrainingController.unpublish,
);

trainingRouter.post(
  '/courses/:courseId/evaluations',
  validateRequest({
    params: trainingCourseIdParamSchema,
    body: createTrainingEvaluationSchema,
  }),
  TrainingController.evaluate,
);

trainingRouter.post(
  '/courses/:courseId/attachments',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: trainingCourseIdParamSchema }),
  authorizeTrainingUpload,
  handleTrainingUpload,
  TrainingController.uploadAttachment,
);

trainingRouter.post(
  '/courses/:courseId/attachments/direct-upload-intent',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: trainingCourseIdParamSchema }),
  authorizeTrainingUpload,
  validateRequest({ body: trainingDirectUploadIntentSchema }),
  TrainingController.directUploadIntent,
);

trainingRouter.post(
  '/courses/:courseId/attachments/direct-upload-complete',
  uploadRateLimiter,
  requireRoles(...UPLOAD_ROLES),
  validateRequest({ params: trainingCourseIdParamSchema }),
  authorizeTrainingUpload,
  validateRequest({ body: trainingDirectUploadCompleteSchema }),
  TrainingController.directUploadComplete,
);

trainingRouter.get(
  '/courses/:courseId/attachments/:attachmentId/file-url',
  validateRequest({ params: trainingAttachmentIdParamSchema }),
  TrainingController.attachmentUrl,
);

trainingRouter.get(
  '/courses/:courseId/attachments/:attachmentId/file',
  validateRequest({ params: trainingAttachmentIdParamSchema }),
  TrainingController.downloadAttachment,
);

trainingRouter.delete(
  '/courses/:courseId/attachments/:attachmentId',
  validateRequest({ params: trainingAttachmentIdParamSchema }),
  TrainingController.deleteAttachment,
);
