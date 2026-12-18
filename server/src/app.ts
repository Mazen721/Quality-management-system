import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { connectDatabase, pingDatabase } from './config/db.js';
import { loadEnv, type ServerEnv } from './config/env.js';
import { compressionMiddleware } from './middlewares/compression.middleware.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { requestIdMiddleware } from './middlewares/requestId.middleware.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { checklistRouter } from './modules/checklist/checklist.routes.js';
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
import { maybeDrainOutbox } from './modules/outbox/outbox.service.js';
import { sendError, sendSuccess } from './utils/api-response.js';
import { API_ERROR_CODES } from '@qms/shared';

export function createApp(env: ServerEnv = loadEnv()): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_URL,
      credentials: true,
      maxAge: 86400,
    }),
  );
  if (!env.VERCEL) {
    app.use(compressionMiddleware());
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // Liveness probe: static, instant, and deliberately placed before the
  // Vercel lazy-DB middleware so it never waits on MongoDB or leaks DB state.
  app.get('/api/health', (_req, res) => {
    sendSuccess(res, { status: 'ok' });
  });

  if (env.VERCEL) {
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

  // Readiness probe: pings MongoDB with a short timeout and never exposes
  // internal hostnames or driver errors.
  app.get('/api/ready', async (_req, res) => {
    const ready = await pingDatabase(2000);
    if (!ready) {
      sendError(res, {
        statusCode: 503,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: 'الخدمة غير جاهزة حالياً؛ قاعدة البيانات غير متاحة.',
      });
      return;
    }
    sendSuccess(res, { status: 'ready' });
  });

  // Opportunistic outbox drain: side effects queued by a previous
  // (possibly frozen) serverless instance complete on later traffic.
  app.use((_req, _res, next) => {
    maybeDrainOutbox();
    next();
  });

  const legacyRoutesEnabled =
    env.NODE_ENV === 'test' || env.ENABLE_LEGACY_001_ROUTES;

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/faculties', facultiesRouter);
  app.use('/api/programs', programsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use('/api/checklist', checklistRouter);
  app.use('/api/training', trainingRouter);
  if (legacyRoutesEnabled) {
    app.use('/api/events', eventsRouter);
    app.use('/api/submissions', submissionsRouter);
    app.use('/api/dashboards', dashboardsRouter);
    app.use('/api/reports', reportsRouter);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
