import { Router } from 'express';
import {
  USER_ROLES,
  createFacultySchema,
  createProgramSchema,
  facultyListQuerySchema,
  idParamSchema,
  programListQuerySchema,
  updateFacultySchema,
  updateProgramSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  createFacultyController,
  createProgramController,
  deleteFacultyController,
  deleteProgramController,
  listFacultiesController,
  listProgramsController,
  updateFacultyController,
  updateProgramController,
} from './hierarchy.controller.js';

export const facultiesRouter = Router();
export const programsRouter = Router();

facultiesRouter.use(authenticateJwt);
facultiesRouter.get(
  '/',
  requireRoles(
    USER_ROLES.SYSTEM_ADMIN,
    USER_ROLES.CENTER_ADMIN,
    USER_ROLES.FACULTY_UNIT_DIRECTOR,
  ),
  validateRequest({ query: facultyListQuerySchema }),
  listFacultiesController,
);
facultiesRouter.post(
  '/',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ body: createFacultySchema }),
  createFacultyController,
);
facultiesRouter.patch(
  '/:id',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema, body: updateFacultySchema }),
  updateFacultyController,
);
facultiesRouter.delete(
  '/:id',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema }),
  deleteFacultyController,
);

programsRouter.use(authenticateJwt);
programsRouter.get(
  '/',
  requireRoles(
    USER_ROLES.SYSTEM_ADMIN,
    USER_ROLES.CENTER_ADMIN,
    USER_ROLES.FACULTY_UNIT_DIRECTOR,
  ),
  validateRequest({ query: programListQuerySchema }),
  listProgramsController,
);
programsRouter.post(
  '/',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ body: createProgramSchema }),
  createProgramController,
);
programsRouter.patch(
  '/:id',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema, body: updateProgramSchema }),
  updateProgramController,
);
programsRouter.delete(
  '/:id',
  requireRoles(USER_ROLES.SYSTEM_ADMIN),
  validateRequest({ params: idParamSchema }),
  deleteProgramController,
);
