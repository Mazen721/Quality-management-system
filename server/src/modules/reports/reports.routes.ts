import { Router } from 'express';
import { USER_ROLES, reportFilterQuerySchema } from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { exportRateLimiter } from '../../middlewares/rateLimiter.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  exportSubmissionsExcelController,
  exportSubmissionsPdfController,
} from './reports.controller.js';

export const reportsRouter = Router();

reportsRouter.use(
  authenticateJwt,
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.FACULTY_UNIT_DIRECTOR),
  exportRateLimiter,
);

reportsRouter.get(
  '/submissions/excel',
  validateRequest({ query: reportFilterQuerySchema }),
  exportSubmissionsExcelController,
);

reportsRouter.get(
  '/submissions/pdf',
  validateRequest({ query: reportFilterQuerySchema }),
  exportSubmissionsPdfController,
);
