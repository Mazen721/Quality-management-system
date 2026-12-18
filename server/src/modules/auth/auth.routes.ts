import { Router } from 'express';
import {
  changePasswordSchema,
  demoLoginSchema,
  loginSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
import {
  authRateLimiter,
  changePasswordRateLimiter,
  loginRateLimiter,
  refreshIpRateLimiter,
  refreshRateLimiter,
} from '../../middlewares/rateLimiter.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import {
  changePasswordController,
  loginController,
  logoutController,
  meController,
  refreshController,
} from './auth.controller.js';
import {
  demoLoginController,
  listDemoAccountsController,
} from './demo-auth.controller.js';

export const authRouter = Router();

// Broad auth cap with /me explicitly excluded inside authRateLimiter.
authRouter.use(authRateLimiter);

authRouter.post(
  '/login',
  loginRateLimiter,
  validateRequest({ body: loginSchema }),
  loginController,
);
authRouter.post(
  '/refresh',
  refreshIpRateLimiter,
  refreshRateLimiter,
  refreshController,
);
authRouter.post('/logout', authenticateJwt, logoutController);
authRouter.get('/me', authenticateJwt, meController);
authRouter.patch(
  '/change-password',
  authenticateJwt,
  changePasswordRateLimiter,
  validateRequest({ body: changePasswordSchema }),
  changePasswordController,
);

authRouter.get('/demo-accounts', listDemoAccountsController);
authRouter.post(
  '/demo-login',
  loginRateLimiter,
  validateRequest({ body: demoLoginSchema }),
  demoLoginController,
);
