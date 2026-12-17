import { timingSafeEqual } from 'node:crypto';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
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

  // TEMPORARY one-shot training demo seed endpoint (removed after seeding).
  app.post('/api/internal/seed-training', async (req, res, next) => {
    try {
      const expected = process.env.SEED_SECRET ?? '';
      const provided = req.header('x-seed-secret') ?? '';
      const a = Buffer.from(provided);
      const b = Buffer.from(expected);
      if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
        res.status(404).json({ success: false });
        return;
      }
      if (mongoose.connection.name !== 'Quality-manegment11') {
        res.status(400).json({
          success: false,
          error: `Refusing to seed database "${mongoose.connection.name}"; expected Quality-manegment11.`,
        });
        return;
      }
      const { seedTrainingDemoData } = await import('./seeds/seed.js');
      const training = await seedTrainingDemoData();
      sendSuccess(res, { createdCourses: training.createdCourses });
    } catch (error) {
      next(error);
    }
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
