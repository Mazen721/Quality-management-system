import { createApp } from '../src/app.js';

/**
 * Vercel serverless entry point (backend project root = server/).
 * The Express app itself is the handler; server/vercel.json rewrites every
 * path here. MongoDB connects lazily on the first request and is cached
 * across warm invocations (see src/app.ts + src/config/db.ts). There is no
 * listen() and no Socket.io server in this mode.
 */
const app = createApp();

export default app;
