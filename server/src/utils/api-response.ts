import type { Response } from 'express';
import type { ApiErrorCode } from '@qms/shared';
import type { FieldErrorMap } from './app-error.js';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: ApiErrorCode;
    messageAr: string;
    fieldErrors?: FieldErrorMap;
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: PaginationMeta,
): Response {
  const payload: ApiSuccessEnvelope<T> = meta
    ? { success: true, data, meta }
    : { success: true, data };
  return res.status(statusCode).json(payload);
}

export function sendError(
  res: Response,
  params: {
    statusCode: number;
    code: ApiErrorCode;
    messageAr: string;
    fieldErrors?: FieldErrorMap;
  },
): Response {
  const errorBody: ApiErrorEnvelope['error'] = {
    code: params.code,
    messageAr: params.messageAr,
  };
  if (params.fieldErrors && Object.keys(params.fieldErrors).length > 0) {
    errorBody.fieldErrors = params.fieldErrors;
  }
  return res.status(params.statusCode).json({
    success: false,
    error: errorBody,
  });
}
