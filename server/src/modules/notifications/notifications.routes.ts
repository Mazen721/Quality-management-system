import { Router } from 'express';
import { idParamSchema, notificationsListQuerySchema } from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { NotificationsController } from './notifications.controller.js';

export const notificationsRouter = Router();

notificationsRouter.use(authenticateJwt);

notificationsRouter.get(
  '/',
  validateRequest({ query: notificationsListQuerySchema }),
  NotificationsController.list,
);

notificationsRouter.get(
  '/unread-count',
  NotificationsController.unreadCount,
);

notificationsRouter.patch(
  '/read-all',
  NotificationsController.markAllRead,
);

notificationsRouter.patch(
  '/:id/read',
  validateRequest({ params: idParamSchema }),
  NotificationsController.markRead,
);
