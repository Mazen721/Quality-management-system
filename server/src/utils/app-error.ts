import type { ApiErrorCode } from '@qms/shared';
import type { ZodIssue } from 'zod';

export type FieldErrorMap = Record<string, string[]>;

export function formatZodIssues(issues: readonly ZodIssue[]): FieldErrorMap {
  const fieldErrors: FieldErrorMap = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_root';
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }
  return fieldErrors;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ApiErrorCode;
  public readonly messageAr: string;
  public readonly fieldErrors?: FieldErrorMap;

  constructor(params: {
    statusCode: number;
    code: ApiErrorCode;
    messageAr: string;
    fieldErrors?: FieldErrorMap;
  }) {
    super(params.messageAr);
    this.name = 'AppError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    this.messageAr = params.messageAr;
    this.fieldErrors = params.fieldErrors;
  }
}
