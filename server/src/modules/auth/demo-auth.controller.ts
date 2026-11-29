import type { NextFunction, Request, Response } from 'express';
import { API_ERROR_CODES, type DemoLoginInput } from '@qms/shared';
import { AppError } from '../../utils/app-error.js';
import { sendSuccess } from '../../utils/api-response.js';
import { buildRefreshCookieOptions } from './auth.controller.js';
import { AuthService, REFRESH_COOKIE_NAME } from './auth.service.js';

function assertDemoLoginEnabled(): void {
  if (process.env.ENABLE_DEMO_LOGIN !== 'true') {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'خدمة الدخول التجريبي غير مفعلة في هذه البيئة.',
    });
  }
}

export async function listDemoAccountsController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    assertDemoLoginEnabled();
    const accounts = await AuthService.listDemoAccounts();
    sendSuccess(res, { accounts });
  } catch (err) {
    next(err);
  }
}

export async function demoLoginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    assertDemoLoginEnabled();
    const body = req.body as DemoLoginInput;
    const session = await AuthService.demoLogin(body.email, req);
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
