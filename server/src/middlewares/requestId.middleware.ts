import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.headers['x-request-id'];
  const candidate = typeof incoming === 'string' ? incoming.trim() : '';
  const requestId =
    /^[A-Za-z0-9._-]{1,128}$/.test(candidate) ? candidate : crypto.randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

export function getRequestId(res: Response): string | undefined {
  const value = res.locals?.requestId;
  return typeof value === 'string' ? value : undefined;
}
