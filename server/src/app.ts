import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { connectDatabase, getDatabaseHealthState } from './config/db.js';
import { loadEnv, type ServerEnv } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { authRateLimiter } from './middlewares/rateLimiter.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { checklistRouter } from './modules/checklist/checklist.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { dashboardsRouter } from './modules/dashboards/dashboards.routes.js';
import { eventsRouter } from './modules/events/events.routes.js';
import {
  facultiesRouter,
  programsRouter,
} from './modules/hierarchy/hierarchy.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { submissionsRouter } from './modules/submissions/submissions.routes.js';
import { trainingRouter } from './modules/training/training.routes.js';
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

  if (process.env.VERCEL) {
    // Serverless has no boot step: connect lazily on the first request and
    // reuse the cached Mongoose connection across warm invocations. No
    // listen() and no Socket.io server exist in this mode; notifications
    // are plain REST (client polling).
    app.use((_req, _res, next) => {
      connectDatabase(env.MONGODB_URI).then(
        () => next(),
        (error: unknown) => next(error),
      );
    });
  }

  app.get('/api/health', (_req, res) => {
    sendSuccess(res, {
      status: 'ok',
      db: getDatabaseHealthState(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRateLimiter, authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/faculties', facultiesRouter);
  app.use('/api/programs', programsRouter);
  app.use('/api/events', eventsRouter);
  app.use('/api/submissions', submissionsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/dashboards', dashboardsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/checklist', checklistRouter);
  app.use('/api/training', trainingRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
