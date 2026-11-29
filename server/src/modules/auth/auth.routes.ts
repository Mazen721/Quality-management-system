import { Router } from 'express';
import {
  changePasswordSchema,
  demoLoginSchema,
  loginSchema,
} from '@qms/shared';
import { authenticateJwt } from '../../middlewares/auth.middleware.js';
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

authRouter.post(
  '/login',
  validateRequest({ body: loginSchema }),
  loginController,
);
authRouter.post('/refresh', refreshController);
authRouter.post('/logout', authenticateJwt, logoutController);
authRouter.get('/me', authenticateJwt, meController);
authRouter.patch(
  '/change-password',
  authenticateJwt,
  validateRequest({ body: changePasswordSchema }),
  changePasswordController,
);

authRouter.get('/demo-accounts', listDemoAccountsController);
authRouter.post(
  '/demo-login',
  validateRequest({ body: demoLoginSchema }),
  demoLoginController,
);
