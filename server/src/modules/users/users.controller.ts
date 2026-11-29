import type { NextFunction, Request, Response } from 'express';
import type {
  CreateUserInput,
  ResetUserPasswordInput,
  UpdateUserInput,
  UpdateUserStatusInput,
  UserListQuery,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { UsersService } from './users.service.js';

export async function listUsersController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const query = (req.validatedQuery ?? req.query) as UserListQuery;
    const { items, meta } = await UsersService.listUsers(actor, query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function createUserController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as CreateUserInput;
    const created = await UsersService.createUser(actor, body, req);
    sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
}

export async function updateUserController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateUserInput;
    const updated = await UsersService.updateUser(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function updateUserStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as UpdateUserStatusInput;
    const updated = await UsersService.updateUserStatus(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

export async function resetUserPasswordController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as ResetUserPasswordInput;
    await UsersService.resetPassword(
      actor,
      String(req.params.id),
      body,
      req,
    );
    sendSuccess(res, { messageAr: 'تمت إعادة تعيين كلمة المرور بنجاح.' });
  } catch (err) {
    next(err);
  }
}
