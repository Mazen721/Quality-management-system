import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';
import { NotificationsService } from './modules/notifications/notifications.service.js';
import { PdfReportRenderer } from './modules/reports/pdf-report.renderer.js';
import {
  closeSocketServer,
  initSocketServer,
} from './providers/socket/socket.provider.js';
import { logger } from './utils/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function runGracefulStep(
  label: string,
  task: () => Promise<void>,
): Promise<boolean> {
  try {
    await task();
    return true;
  } catch (err) {
    logger.error('Failed to close resource during shutdown', {
      step: label,
      error: err,
    });
    return false;
  }
}

export function registerGracefulShutdown(
  httpServer: http.Server,
): (signal: string, exitCode?: number) => Promise<void> {
  let isShuttingDown = false;

  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info('Received shutdown signal; shutting down QMS server', {
      signal,
    });

    const forceTimer = setTimeout(() => {
      logger.error('Timed out waiting for resources; forcing exit', {
        timeoutMs: SHUTDOWN_TIMEOUT_MS,
      });
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    const results = await Promise.all([
      runGracefulStep('Socket.io server', closeSocketServer),
      runGracefulStep('Pending notification emails', () =>
        NotificationsService.waitForPendingEmails(),
      ),
      runGracefulStep('Chromium PDF renderer', () =>
        PdfReportRenderer.closeBrowser(),
      ),
      runGracefulStep('HTTP server', () => {
        httpServer.closeIdleConnections?.();
        return new Promise<void>((resolve, reject) => {
          httpServer.close((err) => {
            if (err) {
              reject(err);
              return;
            }
            resolve();
          });
        });
      }),
    ]);

    const dbClosed = await runGracefulStep(
      'MongoDB connection',
      disconnectDatabase,
    );
    clearTimeout(forceTimer);

    const allSucceeded = results.every(Boolean) && dbClosed;
    process.exit(allSucceeded ? exitCode : 1);
  };

  process.on('SIGINT', () => void shutdown('SIGINT', 0));
  process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { reason });
    void shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: err });
    void shutdown('uncaughtException', 1);
  });

  return shutdown;
}

async function startServer(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);

  const app = createApp(env);
  const httpServer = http.createServer(app);
  await initSocketServer(httpServer, env);
  registerGracefulShutdown(httpServer);

  httpServer.listen(env.PORT, () => {
    logger.info('QMS server listening', {
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
    });
  });
}

const isEntryPoint =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1]!)).href === import.meta.url;

if (isEntryPoint) {
  void startServer().catch((err: unknown) => {
    logger.error('Failed to start QMS server', { error: err });
    process.exit(1);
  });
}
