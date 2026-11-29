import type { NextFunction, Request, RequestHandler, Response } from 'express';
import mongoose, { type Types } from 'mongoose';
import { API_ERROR_CODES, USER_ROLES, type UserRole } from '@qms/shared';
import { AppError } from '../utils/app-error.js';
import type { AuthenticatedActor } from './auth.middleware.js';

export type ScopeResourceDomain = 'FACULTY' | 'PROGRAM' | 'EVENT' | 'SUBMISSION';

export function getAuthenticatedActor(req: Request): AuthenticatedActor {
  if (!req.actor) {
    throw new AppError({
      statusCode: 401,
      code: API_ERROR_CODES.UNAUTHENTICATED,
      messageAr: 'يجب تسجيل الدخول للوصول إلى هذا المورد.',
    });
  }
  return req.actor;
}

export function requireRoles(...allowedRoles: readonly UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const actor = getAuthenticatedActor(req);
      if (!allowedRoles.includes(actor.role)) {
        throw new AppError({
          statusCode: 403,
          code: API_ERROR_CODES.FORBIDDEN_ROLE,
          messageAr: 'ليس لديك الصلاحية اللازمة لتنفيذ هذا الإجراء.',
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function getVisibleEventIds(): Promise<Types.ObjectId[]> {
  if (mongoose.connection.readyState !== 1) {
    return [];
  }
  const visibleEvents = await mongoose.connection
    .collection('events')
    .find({ isVisibleToUnits: true }, { projection: { _id: 1 } })
    .toArray();
  return visibleEvents.map((doc) => doc._id as Types.ObjectId);
}

export async function buildScopeFilter(
  actor: AuthenticatedActor,
  domain: ScopeResourceDomain,
): Promise<Record<string, unknown>> {
  if (
    actor.role === USER_ROLES.SYSTEM_ADMIN ||
    actor.role === USER_ROLES.CENTER_ADMIN
  ) {
    return {};
  }

  if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    if (!actor.facultyObjectId) {
      return { _id: { $in: [] } };
    }

    if (domain === 'FACULTY') {
      return { _id: actor.facultyObjectId };
    }
    if (domain === 'PROGRAM') {
      return { facultyId: actor.facultyObjectId };
    }
    if (domain === 'EVENT') {
      return { isVisibleToUnits: true };
    }

    const visibleEventIds = await getVisibleEventIds();
    return {
      facultyId: actor.facultyObjectId,
      eventId: { $in: visibleEventIds },
    };
  }

  // REVIEWER is strictly isolated to assigned visible submissions
  if (domain === 'SUBMISSION') {
    const visibleEventIds = await getVisibleEventIds();
    return {
      assignedReviewerId: actor.objectId,
      eventId: { $in: visibleEventIds },
    };
  }

  return { _id: { $in: [] } };
}
