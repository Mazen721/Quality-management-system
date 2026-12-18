import type { ErrorRequestHandler, Request, Response } from 'express';
import { API_ERROR_CODES } from '@qms/shared';
import { ZodError } from 'zod';
import { getRequestId } from './requestId.middleware.js';
import { sendError } from '../utils/api-response.js';
import { AppError, formatZodIssues } from '../utils/app-error.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, {
    statusCode: 404,
    code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
    messageAr: 'المسار أو المورد المطلوب غير موجود.',
  });
}

export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next,
): void => {
  if (err instanceof AppError) {
    sendError(res, {
      statusCode: err.statusCode,
      code: err.code,
      messageAr: err.messageAr,
      fieldErrors: err.fieldErrors,
    });
    return;
  }

  if (err instanceof ZodError) {
    sendError(res, {
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: err.issues[0]?.message ?? 'البيانات المدخلة غير صالحة.',
      fieldErrors: formatZodIssues(err.issues),
    });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    sendError(res, {
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'تنسيق بيانات الطلب غير صالح.',
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    ('type' in err || 'status' in err) &&
    ((err as { type?: string }).type === 'entity.too.large' ||
      (err as { status?: number }).status === 413)
  ) {
    sendError(res, {
      statusCode: 413,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'حجم بيانات الطلب يتجاوز الحد الأقصى المسموح به.',
    });
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    sendError(res, {
      statusCode: 409,
      code: API_ERROR_CODES.STATE_CONFLICT,
      messageAr: 'القيمة المدخلة مسجلة مسبقاً؛ يرجى استخدام قيمة فريدة.',
    });
    return;
  }

  logger.error('Unhandled server error', {
    requestId: getRequestId(res),
    method: req.method,
    path: req.originalUrl,
    error: err,
  });
  sendError(res, {
    statusCode: 500,
    code: API_ERROR_CODES.INTERNAL_ERROR,
    messageAr: 'حدث خطأ داخلي غير متوقع في الخادم، يرجى المحاولة لاحقاً.',
  });
};
