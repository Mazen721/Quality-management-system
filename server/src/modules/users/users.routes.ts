import { Router } from 'express';
import {
  USER_ROLES,
  createUserSchema,
  idParamSchema,
  resetUserPasswordSchema,
  updateUserSchema,
  updateUserStatusSchema,
  userListQuerySchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  createUserController,
  listUsersController,
  resetUserPasswordController,
  updateUserController,
  updateUserStatusController,
} from './users.controller.js';

export const usersRouter = Router();

usersRouter.use(authenticateJwt);

usersRouter.get(
  '/',
  requireRoles(USER_ROLES.SYSTEM_ADMIN, USER_ROLES.CENTER_ADMIN),
  validateRequest({ query: userListQuerySchema }),
  listUsersController,
);

usersRouter.post(
  '/',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ body: createUserSchema }),
  createUserController,
);

usersRouter.patch(
  '/:id',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema, body: updateUserSchema }),
  updateUserController,
);

usersRouter.patch(
  '/:id/status',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema, body: updateUserStatusSchema }),
  updateUserStatusController,
);

usersRouter.post(
  '/:id/reset-password',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema, body: resetUserPasswordSchema }),
  resetUserPasswordController,
);
