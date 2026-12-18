import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { ChangePasswordInput, LoginInput } from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import {
  AuthService,
  parseDurationToMs,
  REFRESH_COOKIE_NAME,
} from './auth.service.js';

export function buildRefreshCookieOptions(): CookieOptions {
  const env = loadEnv();
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    path: '/api/auth',
    maxAge: parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
  };
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body = req.body as LoginInput;
    const session = await AuthService.login(body, req);
    res.cookie(
      REFRESH_COOKIE_NAME,
      session.refreshToken,
      buildRefreshCookieOptions(),
    );
    sendSuccess(res, session.response);
  } catch (err) {
    next(err);
  }
}

export async function refreshController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const session = await AuthService.refresh(rawCookie);
    res.cookie(
      REFRESH_COOKIE_NAME,
      session.refreshToken,
      buildRefreshCookieOptions(),
    );
    sendSuccess(res, session.response);
  } catch (err) {
    next(err);
  }
}

export async function logoutController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    await AuthService.logout(
      actor,
      req,
      req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined,
    );
    const { maxAge: _maxAge, ...clearOptions } = buildRefreshCookieOptions();
    res.clearCookie(REFRESH_COOKIE_NAME, clearOptions);
    sendSuccess(res, { messageAr: 'تم تسجيل الخروج بنجاح.' });
  } catch (err) {
    next(err);
  }
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const user = await AuthService.getMe(actor.id);
    sendSuccess(res, { user });
  } catch (err) {
    next(err);
  }
}

export async function changePasswordController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const body = req.body as ChangePasswordInput;
    const session = await AuthService.changePassword(actor, body, req);
    res.cookie(
      REFRESH_COOKIE_NAME,
      session.refreshToken,
      buildRefreshCookieOptions(),
    );
    sendSuccess(res, session.response);
  } catch (err) {
    next(err);
  }
}
