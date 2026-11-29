import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { getDatabaseHealthState } from './config/db.js';
import { loadEnv, type ServerEnv } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { authRouter } from './modules/auth/auth.routes.js';
import {
  facultiesRouter,
  programsRouter,
} from './modules/hierarchy/hierarchy.routes.js';
import { usersRouter } from './modules/users/users.routes.js';
import { sendSuccess } from './utils/api-response.js';

export function createApp(env: ServerEnv = loadEnv()): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    sendSuccess(res, {
      status: 'ok',
      db: getDatabaseHealthState(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/faculties', facultiesRouter);
  app.use('/api/programs', programsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
