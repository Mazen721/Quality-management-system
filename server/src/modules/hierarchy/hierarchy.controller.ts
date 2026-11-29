import type { NextFunction, Request, Response } from 'express';
import type {
  CreateFacultyInput,
  CreateProgramInput,
  FacultyListQuery,
  ProgramListQuery,
  UpdateFacultyInput,
  UpdateProgramInput,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { HierarchyService } from './hierarchy.service.js';

export async function listFacultiesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as FacultyListQuery;
    const { items, meta } = await HierarchyService.listFaculties(actor, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function createFacultyController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as CreateFacultyInput;
    const faculty = await HierarchyService.createFaculty(actor, body, req);
    sendSuccess(res, faculty, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateFacultyController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateFacultyInput;
    const faculty = await HierarchyService.updateFaculty(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, faculty);
  } catch (err) {
    next(err);
  }
}

export async function deleteFacultyController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    await HierarchyService.deleteFaculty(actor, String(req.params.id), req);
    sendSuccess(res, { messageAr: 'تم حذف الكلية بنجاح.' });
  } catch (err) {
    next(err);
  }
}

export async function listProgramsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as ProgramListQuery;
    const { items, meta } = await HierarchyService.listPrograms(actor, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function createProgramController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as CreateProgramInput;
    const program = await HierarchyService.createProgram(actor, body, req);
    sendSuccess(res, program, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateProgramController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateProgramInput;
    const program = await HierarchyService.updateProgram(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, program);
  } catch (err) {
    next(err);
  }
}

export async function deleteProgramController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    await HierarchyService.deleteProgram(actor, String(req.params.id), req);
    sendSuccess(res, { messageAr: 'تم حذف البرنامج الأكاديمي بنجاح.' });
  } catch (err) {
    next(err);
  }
}
