import { Router } from 'express';
import {
  USER_ROLES,
  auditExportFormatParamSchema,
  auditLogListQuerySchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { exportRateLimiter } from '../../middlewares/rateLimiter.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  exportAuditLogsController,
  listAuditLogsController,
} from './audit.controller.js';

export const auditRouter = Router();

auditRouter.use(
  authenticateJwt,
  requireRoles(USER_ROLES.SYSTEM_ADMIN, USER_ROLES.CENTER_ADMIN),
);

auditRouter.get(
  '/',
  validateRequest({ query: auditLogListQuerySchema }),
  listAuditLogsController,
);

auditRouter.get(
  '/export/:format',
  exportRateLimiter,
  validateRequest({
    params: auditExportFormatParamSchema,
    query: auditLogListQuerySchema,
  }),
  exportAuditLogsController,
);
