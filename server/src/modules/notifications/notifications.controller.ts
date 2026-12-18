import type { NextFunction, Request, Response } from 'express';
import type { NotificationsListQuery } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { NotificationsService } from './notifications.service.js';

export class NotificationsController {
  static async list(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const query = req.validatedQuery as NotificationsListQuery;
      const result = await NotificationsService.listNotifications(actor, query);
      sendSuccess(res, result.data, 200, result.meta);
    } catch (err) {
      next(err);
    }
  }

  static async unreadCount(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const result = await NotificationsService.getUnreadCount(actor);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }

  static async markRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const result = await NotificationsService.markAsRead(
        actor,
        String(req.params.id),
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }

  static async markAllRead(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const result = await NotificationsService.markAllAsRead(actor);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
}
