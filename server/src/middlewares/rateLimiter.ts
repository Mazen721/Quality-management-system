import type { Request, Response } from 'express';
import {
  ipKeyGenerator,
  rateLimit,
  type RateLimitRequestHandler,
} from 'express-rate-limit';
import { API_ERROR_CODES } from '@qms/shared';
import { sendError } from '../utils/api-response.js';

export interface RateLimiterConfig {
  windowMs: number;
  limit: number;
  messageAr: string;
  skip?: (req: Request) => boolean;
  keyGenerator?: (req: Request) => string;
}

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === 'test';
}

function clientIpKey(req: Request): string {
  const ip = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
  return ipKeyGenerator(ip);
}

export function createRateLimiter(
  config: RateLimiterConfig,
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: config.windowMs,
    limit: config.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip:
      config.skip ??
      ((_req: Request) => isTestEnvironment()),
    ...(config.keyGenerator
      ? { keyGenerator: (req) => config.keyGenerator!(req) }
      : {}),
    handler: (_req: Request, res: Response) => {
      sendError(res, {
        statusCode: 429,
        code: API_ERROR_CODES.RATE_LIMITED,
        messageAr: config.messageAr,
      });
    },
  });
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function normalizedLoginEmail(req: Request): string {
  const body = req.body as { email?: unknown } | undefined;
  if (body && typeof body.email === 'string') {
    return body.email.trim().toLowerCase();
  }
  return '';
}

/**
 * Broad auth bucket (kept for compatibility) but explicitly excludes
 * GET /api/auth/me so polling the current user never consumes the strict
 * authentication budget.
 */
export const authRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 150,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات المصادقة؛ يرجى الانتظار والمحاولة بعد 15 دقيقة.',
  skip: (req) => {
    if (isTestEnvironment()) return true;
    const path = (req.path || req.originalUrl || '').split('?')[0] ?? '';
    return req.method === 'GET' && /(?:^|\/)me\/?$/.test(path);
  },
});

/**
 * Credential bucket keyed by normalizedEmail + client IP so shared campus
 * NAT addresses do not lock out an entire university when one account is
 * attacked.
 */
export const loginRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 20,
  messageAr:
    'تم تجاوز الحد المسموح لمحاولات تسجيل الدخول؛ يرجى المحاولة لاحقاً.',
  keyGenerator: (req) => {
    const email = normalizedLoginEmail(req);
    const ip = clientIpKey(req);
    return email ? `login:${email}|${ip}` : `login:${ip}`;
  },
});

export const refreshRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 60,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات تجديد الجلسة؛ يرجى المحاولة لاحقاً.',
  keyGenerator: (req) => `refresh:${clientIpKey(req)}`,
});

export const changePasswordRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 10,
  messageAr:
    'تم تجاوز الحد المسموح لمحاولات تغيير كلمة المرور؛ يرجى المحاولة لاحقاً.',
  keyGenerator: (req) => {
    const actorId = req.actor?.id;
    return actorId
      ? `change-password:user:${actorId}`
      : `change-password:ip:${clientIpKey(req)}`;
  },
});

// Backward-compatible alias for callers/tests that used the credential bucket.
export const authCredentialRateLimiter = loginRateLimiter;

export const uploadRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 30,
  messageAr:
    'تم تجاوز الحد المسموح لعمليات رفع الوثائق؛ يرجى المحاولة بعد قليل.',
});

export const exportRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 20,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات تصدير التقارير؛ يرجى المحاولة بعد قليل.',
});
