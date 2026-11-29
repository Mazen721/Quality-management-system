import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { loadEnv } from './config/env.js';

async function startServer(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);

  const app = createApp(env);
  const httpServer = http.createServer(app);

  httpServer.listen(env.PORT, () => {
    console.info(`QMS server listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.info(`Received ${signal}; shutting down QMS server...`);
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void startServer().catch((err: unknown) => {
  console.error('Failed to start QMS server:', err);
  process.exit(1);
});
