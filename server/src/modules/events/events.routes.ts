import { Router } from 'express';
import {
  USER_ROLES,
  createEventSchema,
  eventListQuerySchema,
  idParamSchema,
  updateEventClosureSchema,
  updateEventSchema,
  updateEventVisibilitySchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { requireRoles } from '../../middlewares/rbac.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  createEventController,
  getEventByIdController,
  listEventsController,
  syncEventTargetsController,
  updateEventClosureController,
  updateEventController,
  updateEventVisibilityController,
} from './events.controller.js';

export const eventsRouter = Router();

eventsRouter.use(authenticateJwt);

eventsRouter.get(
  '/',
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.FACULTY_UNIT_DIRECTOR),
  validateRequest({ query: eventListQuerySchema }),
  listEventsController,
);

eventsRouter.get(
  '/:id',
  requireRoles(USER_ROLES.CENTER_ADMIN, USER_ROLES.FACULTY_UNIT_DIRECTOR),
  validateRequest({ params: idParamSchema }),
  getEventByIdController,
);

eventsRouter.post(
  '/',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ body: createEventSchema }),
  createEventController,
);

eventsRouter.patch(
  '/:id',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ params: idParamSchema, body: updateEventSchema }),
  updateEventController,
);

eventsRouter.patch(
  '/:id/visibility',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ params: idParamSchema, body: updateEventVisibilitySchema }),
  updateEventVisibilityController,
);

eventsRouter.post(
  '/:id/sync-targets',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ params: idParamSchema }),
  syncEventTargetsController,
);

eventsRouter.patch(
  '/:id/closure',
  requireRoles(USER_ROLES.CENTER_ADMIN),
  validateRequest({ params: idParamSchema, body: updateEventClosureSchema }),
  updateEventClosureController,
);
