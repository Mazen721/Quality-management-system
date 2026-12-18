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
  getAuditLogController,
  listAuditLogsController,
} from './audit.controller.js';

export const auditRouter = Router();

// Owner decision 2026-12-01: the audit trail is visible to the System
// Admin ONLY — not to the Centre Director or any other role.
auditRouter.use(authenticateJwt, requireRoles(USER_ROLES.SYSTEM_ADMIN));

auditRouter.get(
  '/',
  validateRequest({ query: auditLogListQuerySchema }),
  listAuditLogsController,
);

auditRouter.get('/:id', getAuditLogController);
auditRouter.get(
  '/export/:format',
  exportRateLimiter,
  validateRequest({
    params: auditExportFormatParamSchema,
    query: auditLogListQuerySchema,
  }),
  exportAuditLogsController,
);
