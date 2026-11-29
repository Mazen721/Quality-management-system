import type { Request, Response } from 'express';
import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import { API_ERROR_CODES } from '@qms/shared';
import { sendError } from '../utils/api-response.js';

export interface RateLimiterConfig {
  windowMs: number;
  limit: number;
  messageAr: string;
  skip?: (req: Request) => boolean;
}

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === 'test';
}

export function createRateLimiter(
  config: RateLimiterConfig,
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: config.windowMs,
    limit: config.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: config.skip ?? isTestEnvironment,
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

export const authRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 150,
  messageAr:
    'تم تجاوز الحد المسموح لطلبات المصادقة؛ يرجى الانتظار والمحاولة بعد 15 دقيقة.',
});

export const authCredentialRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES_MS,
  limit: 20,
  messageAr:
    'تم تجاوز الحد المسموح لمحاولات تسجيل الدخول؛ يرجى المحاولة لاحقاً.',
});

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
