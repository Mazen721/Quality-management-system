import type { NextFunction, Request, Response } from 'express';
import type { DashboardVisibilityQuery } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { DashboardsService } from './dashboards.service.js';

export async function getUniversityDashboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as DashboardVisibilityQuery;
    const dashboard = await DashboardsService.getUniversityDashboard(
      actor,
      query.visibilityMode ?? 'published',
    );
    sendSuccess(res, dashboard);
  } catch (err) {
    next(err);
  }
}

export async function getFacultyDashboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as DashboardVisibilityQuery;
    const dashboard = await DashboardsService.getFacultyDashboard(
      actor,
      String(req.params.facultyId),
      query.visibilityMode ?? 'published',
    );
    sendSuccess(res, dashboard);
  } catch (err) {
    next(err);
  }
}

export async function getProgramDashboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as DashboardVisibilityQuery;
    const dashboard = await DashboardsService.getProgramDashboard(
      actor,
      String(req.params.programId),
      query.visibilityMode ?? 'published',
    );
    sendSuccess(res, dashboard);
  } catch (err) {
    next(err);
  }
}
