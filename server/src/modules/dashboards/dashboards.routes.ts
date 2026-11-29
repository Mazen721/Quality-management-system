import { Router } from 'express';
import {
  USER_ROLES,
  dashboardVisibilityQuerySchema,
  facultyDashboardParamsSchema,
  programDashboardParamsSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  getFacultyDashboardController,
  getProgramDashboardController,
  getUniversityDashboardController,
} from './dashboards.controller.js';

export const dashboardsRouter = Router();

dashboardsRouter.use(authenticateJwt);

dashboardsRouter.get(
  '/university',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ query: dashboardVisibilityQuerySchema }),
  getUniversityDashboardController,
);

dashboardsRouter.get(
  '/faculties/:facultyId',
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.FACULTY_UNIT_DIRECTOR),
  validateRequest({
    params: facultyDashboardParamsSchema,
    query: dashboardVisibilityQuerySchema,
  }),
  getFacultyDashboardController,
);

dashboardsRouter.get(
  '/programs/:programId',
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.FACULTY_UNIT_DIRECTOR),
  validateRequest({
    params: programDashboardParamsSchema,
    query: dashboardVisibilityQuerySchema,
  }),
  getProgramDashboardController,
);
