import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import {
  API_ERROR_CODES,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { loadEnv } from '../config/env.js';
import { UserModel } from '../modules/users/user.model.js';
import { AppError } from '../utils/app-error.js';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  type: 'access';
}

export interface AuthenticatedActor {
  id: string;
  objectId: Types.ObjectId;
  email: string;
  fullNameAr: string;
  role: UserRole;
  jobTitleAr: UserJobTitleAr;
  facultyId: string | null;
  facultyObjectId: Types.ObjectId | null;
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token.trim();
}

export async function authenticateJwt(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'يجب تسجيل الدخول للوصول إلى هذا المورد.',
      });
    }

    const env = loadEnv();
    let decoded: AccessTokenPayload;
    try {
      decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    } catch {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'انتهت صلاحية الجلسة أو رمز التحقق غير صالح.',
      });
    }

    if (decoded.type !== 'access' || !decoded.sub) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'رمز المصادقة غير صالح.',
      });
    }

    const user = await UserModel.findById(decoded.sub).select(
      'email fullNameAr role jobTitleAr facultyId isActive tokenVersion',
    );

    if (!user || !user.isActive || user.tokenVersion !== decoded.tokenVersion) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.SESSION_REVOKED,
        messageAr:
          'تم إنهاء الجلسة أو تعطيل الحساب؛ يرجى تسجيل الدخول مجدداً.',
      });
    }

    const facultyObjectId = user.facultyId
      ? (user.facultyId as Types.ObjectId)
      : null;

    req.actor = {
      id: user._id.toHexString(),
      objectId: user._id,
      email: user.email,
      fullNameAr: user.fullNameAr,
      role: user.role as UserRole,
      jobTitleAr: user.jobTitleAr as UserJobTitleAr,
      facultyId: facultyObjectId ? facultyObjectId.toHexString() : null,
      facultyObjectId,
    };

    next();
  } catch (err) {
    next(err);
  }
}
