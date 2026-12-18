import { createHash } from 'node:crypto';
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
    if (req.method === 'GET' && /(?:^|\/)me\/?$/.test(path)) return true;
    // Refresh has dedicated per-session + generous per-IP limiters; the
    // broad per-IP bucket would choke a whole campus behind one NAT IP.
    return req.method === 'POST' && /(?:^|\/)refresh\/?$/.test(path);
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

/**
 * Refresh bucket keyed by the session inside the refresh cookie (decoded,
 * not verified — only used for bucketing; forged ids still face the
 * generous per-IP cap below and fail auth). A university campus behind
 * one NAT IP no longer shares a single 60/15min budget.
 */
export function refreshSessionKey(req: Request): string {
  const cookieHeader = req.headers.cookie ?? '';
  const match = /(?:^|;\s*)qms_refresh_token=([^;]+)/.exec(cookieHeader);
  if (match?.[1]) {
    try {
      const payloadPart = decodeURIComponent(match[1]).split('.')[1];
      if (payloadPart) {
        const payload = JSON.parse(
          Buffer.from(payloadPart, 'base64url').toString('utf8'),
        ) as { sub?: unknown; sid?: unknown };
        if (typeof payload.sub === 'string') {
          const sid = typeof payload.sid === 'string' ? payload.sid : 'legacy';
          const digest = createHash('sha256')
            .update(`${payload.sub}:${sid}`)
            .digest('hex')
            .slice(0, 32);
          return `refresh:session:${digest}`;
        }
      }
    } catch {
      // Malformed cookie: fall through to the IP bucket.
    }
  }
  return `refresh:ip:${clientIpKey(req)}`;
}

export const refreshRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 60,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات تجديد الجلسة؛ يرجى المحاولة لاحقاً.',
  keyGenerator: refreshSessionKey,
});

/** Generous per-IP ceiling so forged session ids cannot evade limits. */
export const refreshIpRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 3000,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات تجديد الجلسة؛ يرجى المحاولة لاحقاً.',
  keyGenerator: (req) => `refresh-ip:${clientIpKey(req)}`,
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
