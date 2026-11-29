import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { API_ERROR_CODES } from '@qms/shared';
import type { ZodSchema } from 'zod';
import { AppError, formatZodIssues } from '../utils/app-error.js';

export interface ValidationTargets {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validateRequest(schemas: ValidationTargets): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const targets: Array<{ key: keyof ValidationTargets; value: unknown }> = [
      { key: 'params', value: req.params },
      { key: 'query', value: req.query },
      { key: 'body', value: req.body },
    ];

    for (const target of targets) {
      const schema = schemas[target.key];
      if (!schema) continue;

      const parsed = schema.safeParse(target.value);
      if (!parsed.success) {
        const fieldErrors = formatZodIssues(parsed.error.issues);
        const firstMessage =
          parsed.error.issues[0]?.message ?? 'البيانات المدخلة غير صالحة.';
        next(
          new AppError({
            statusCode: 400,
            code: API_ERROR_CODES.VALIDATION_ERROR,
            messageAr: firstMessage,
            fieldErrors,
          }),
        );
        return;
      }

      if (target.key === 'body') {
        req.body = parsed.data;
      } else if (target.key === 'query') {
        req.validatedQuery = parsed.data;
      } else {
        req.params = parsed.data as Request['params'];
      }
    }

    next();
  };
}
