import type { NextFunction, Request, Response } from 'express';
import type { NotificationsListQuery } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { USER_ROLES } from '@qms/shared';
import { sweepChecklistDeadlineReminders } from '../checklist/checklist-reminders.service.js';
import { NotificationsService } from './notifications.service.js';

/**
 * No cron: opening notifications sweeps due deadline reminders first
 * (own faculty for a faculty manager, all faculties for the centre),
 * so a fresh reminder is already in the list being read.
 */
async function sweepRemindersForActor(
  actor: ReturnType<typeof getAuthenticatedActor>,
): Promise<void> {
  if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    if (actor.facultyObjectId) {
      await sweepChecklistDeadlineReminders({
        facultyId: actor.facultyObjectId,
      });
    }
  } else if (actor.role === USER_ROLES.CENTER_ADMIN) {
    await sweepChecklistDeadlineReminders({ facultyId: null });
  }
}

export class NotificationsController {
  static async list(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await sweepRemindersForActor(actor);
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
      await sweepRemindersForActor(actor);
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
