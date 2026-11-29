import { Router } from 'express';
import { z } from 'zod';
import {
  USER_ROLES,
  assignReviewerSchema,
  createSubmissionNoteSchema,
  idParamSchema,
  objectIdSchema,
  submissionListQuerySchema,
  transitionSubmissionStatusSchema,
  uploadVersionMetadataSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { uploadRateLimiter } from '../../middlewares/rateLimiter.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { handleSingleDocumentUpload } from '../../middlewares/uploadMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { SubmissionsController } from './submissions.controller.js';

const versionDownloadParamsSchema = z.object({
  id: objectIdSchema,
  versionNumber: z.coerce
    .number({ invalid_type_error: 'رقم الإصدار يجب أن يكون عدداً صحيحاً.' })
    .int('رقم الإصدار يجب أن يكون عدداً صحيحاً.')
    .min(1, 'رقم الإصدار يبدأ من 1.'),
});

const SUBMISSIONS_READ_ROLES = [
  USER_ROLES.CENTER_ADMIN,
  USER_ROLES.FACULTY_UNIT_DIRECTOR,
  USER_ROLES.REVIEWER,
] as const;

export const submissionsRouter = Router();

submissionsRouter.use(authenticateJwt);

submissionsRouter.get(
  '/',
  requireRoles(...SUBMISSIONS_READ_ROLES),
  validateRequest({ query: submissionListQuerySchema }),
  SubmissionsController.list,
);

submissionsRouter.get(
  '/:id',
  requireRoles(...SUBMISSIONS_READ_ROLES),
  validateRequest({ params: idParamSchema }),
  SubmissionsController.getById,
);

submissionsRouter.post(
  '/:id/versions',
  uploadRateLimiter,
  requireRoles(USER_ROLES.FACULTY_UNIT_DIRECTOR),
  validateRequest({ params: idParamSchema }),
  handleSingleDocumentUpload,
  validateRequest({ body: uploadVersionMetadataSchema }),
  SubmissionsController.uploadVersion,
);

submissionsRouter.get(
  '/:id/versions/:versionNumber/download',
  requireRoles(...SUBMISSIONS_READ_ROLES),
  validateRequest({ params: versionDownloadParamsSchema }),
  SubmissionsController.downloadVersion,
);

submissionsRouter.patch(
  '/:id/assign-reviewer',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ params: idParamSchema, body: assignReviewerSchema }),
  SubmissionsController.assignReviewer,
);

submissionsRouter.patch(
  '/:id/status',
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.REVIEWER),
  validateRequest({
    params: idParamSchema,
    body: transitionSubmissionStatusSchema,
  }),
  SubmissionsController.transitionStatus,
);

submissionsRouter.post(
  '/:id/notes',
  requireRoles(...SUBMISSIONS_READ_ROLES),
  validateRequest({ params: idParamSchema, body: createSubmissionNoteSchema }),
  SubmissionsController.addNote,
);
