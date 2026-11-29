import type { AuthenticatedActor } from '../middlewares/auth.middleware.js';

declare module 'express-serve-static-core' {
  interface Request {
    actor?: AuthenticatedActor;
    validatedQuery?: unknown;
  }
}

export {};
