import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  type AuthUserDto,
  type ChangePasswordInput,
  type DemoAccountDto,
  type LoginInput,
  type LoginResponseDto,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, type AuditActorContext } from '../audit/audit.service.js';
import { mapUserToDto, type UserMapperInput } from '../users/user.mapper.js';
import { UserModel, type UserDocument } from '../users/user.model.js';

export const REFRESH_COOKIE_NAME = 'qms_refresh_token';
const BCRYPT_ROUNDS = 12;

interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  type: 'refresh';
}

export interface AuthSessionResult {
  response: LoginResponseDto;
  refreshToken: string;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) {
    return 7 * 24 * 60 * 60 * 1000;
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * (multipliers[unit] ?? 24 * 60 * 60 * 1000);
}

function buildAuditActorFromUser(user: {
  _id: UserDocument['_id'];
  email: string;
  fullNameAr: string;
  role: string;
  jobTitleAr: string;
}): AuditActorContext {
  return {
    id: user._id,
    email: user.email,
    fullNameAr: user.fullNameAr,
    role: user.role as UserRole,
    jobTitleAr: user.jobTitleAr,
  };
}

function signTokens(user: {
  _id: UserDocument['_id'];
  role: string;
  tokenVersion: number;
}): { accessToken: string; refreshToken: string } {
  const env = loadEnv();
  const sub = user._id.toHexString();

  const accessToken = jwt.sign(
    {
      sub,
      role: user.role as UserRole,
      tokenVersion: user.tokenVersion,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'] },
  );

  const refreshToken = jwt.sign(
    {
      sub,
      tokenVersion: user.tokenVersion,
      type: 'refresh',
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'] },
  );

  return { accessToken, refreshToken };
}

async function issueSessionForUser(
  user: UserDocument,
): Promise<AuthSessionResult> {
  const { accessToken, refreshToken } = signTokens(user);
  user.refreshTokenHash = hashToken(refreshToken);
  user.lastLoginAt = new Date();
  await user.save();

  const populatedUser = await UserModel.findById(user._id)
    .populate('facultyId', 'nameAr code')
    .lean<UserMapperInput | null>();

  if (!populatedUser) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'تعذر العثور على بيانات المستخدم.',
    });
  }

  return {
    response: {
      accessToken,
      user: mapUserToDto(populatedUser),
    },
    refreshToken,
  };
}

export class AuthService {
  static async login(
    input: LoginInput,
    req: Request,
  ): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail }).select(
      '+passwordHash +refreshTokenHash',
    );

    if (!user || !user.isActive) {
      await AuditService.record({
        actor: {
          id: user?._id ?? null,
          email: normalizedEmail,
          fullNameAr: user?.fullNameAr ?? 'محاولة دخول غير موثقة',
          role: (user?.role as UserRole) ?? 'ANONYMOUS',
          jobTitleAr: user?.jobTitleAr ?? 'مستخدم غير مصرح',
        },
        action: 'AUTH_LOGIN_FAILED',
        summaryAr: !user
          ? 'فشل تسجيل الدخول لعدم وجود حساب مطابق للبريد الإلكتروني.'
          : 'فشل محاولة تسجيل دخول لحساب معطل.',
        entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
        entityId: user ? user._id.toHexString() : normalizedEmail,
        facultyId: user?.facultyId ?? null,
        req,
      });

      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr:
          user && !user.isActive
            ? 'هذا الحساب معطل حالياً؛ يرجى التواصل مع مسؤول النظام.'
            : 'بيانات الدخول غير صحيحة.',
      });
    }

    const passwordMatches = await bcrypt.compare(
      input.password,
      user.passwordHash,
    );
    if (!passwordMatches) {
      await AuditService.record({
        actor: buildAuditActorFromUser(user),
        action: 'AUTH_LOGIN_FAILED',
        summaryAr: 'فشل تسجيل الدخول بسبب كلمة مرور غير صحيحة.',
        entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
        entityId: user._id.toHexString(),
        facultyId: user.facultyId ?? null,
        req,
      });

      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'بيانات الدخول غير صحيحة.',
      });
    }

    const session = await issueSessionForUser(user);

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_LOGIN_SUCCESS',
      summaryAr: `تم تسجيل دخول ${user.fullNameAr} بنجاح.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: user.facultyId ?? null,
      req,
    });

    return session;
  }

  static async refresh(
    rawRefreshToken: string | undefined,
  ): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'رمز تجديد الجلسة غير موجود.',
      });
    }

    const env = loadEnv();
    let payload: RefreshTokenPayload;
    try {
      payload = jwt.verify(
        rawRefreshToken,
        env.JWT_REFRESH_SECRET,
      ) as RefreshTokenPayload;
    } catch {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'انتهت صلاحية رمز تجديد الجلسة.',
      });
    }

    if (payload.type !== 'refresh' || !payload.sub) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: 'رمز تجديد الجلسة غير صالح.',
      });
    }

    const user = await UserModel.findById(payload.sub).select(
      '+refreshTokenHash',
    );
    const incomingHash = hashToken(rawRefreshToken);

    if (
      !user ||
      !user.isActive ||
      user.tokenVersion !== payload.tokenVersion ||
      !user.refreshTokenHash ||
      user.refreshTokenHash !== incomingHash
    ) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.SESSION_REVOKED,
        messageAr:
          'تم إنهاء الجلسة أو تعطيل الحساب؛ يرجى تسجيل الدخول مجدداً.',
      });
    }

    return issueSessionForUser(user);
  }

  static async logout(
    actor: AuthenticatedActor,
    req: Request,
  ): Promise<void> {
    await UserModel.updateOne(
      { _id: actor.objectId },
      { $set: { refreshTokenHash: null } },
    );

    await AuditService.record({
      actor: {
        id: actor.objectId,
        email: actor.email,
        fullNameAr: actor.fullNameAr,
        role: actor.role,
        jobTitleAr: actor.jobTitleAr,
      },
      action: 'AUTH_LOGOUT',
      summaryAr: `تم تسجيل خروج ${actor.fullNameAr}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: actor.id,
      facultyId: actor.facultyObjectId,
      req,
    });
  }

  static async getMe(actorId: string): Promise<AuthUserDto> {
    const user = await UserModel.findById(actorId)
      .populate('facultyId', 'nameAr code')
      .lean<UserMapperInput | null>();

    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'المستخدم غير موجود.',
      });
    }

    return mapUserToDto(user);
  }

  static async changePassword(
    actor: AuthenticatedActor,
    input: ChangePasswordInput,
    req: Request,
  ): Promise<AuthSessionResult> {
    const user = await UserModel.findById(actor.objectId).select(
      '+passwordHash +refreshTokenHash',
    );

    if (!user || !user.isActive) {
      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.SESSION_REVOKED,
        messageAr: 'الحساب غير نشط أو غير موجود.',
      });
    }

    const matches = await bcrypt.compare(
      input.currentPassword,
      user.passwordHash,
    );
    if (!matches) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'كلمة المرور الحالية غير صحيحة.',
        fieldErrors: {
          currentPassword: ['كلمة المرور الحالية غير صحيحة.'],
        },
      });
    }

    user.passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    user.tokenVersion += 1;
    const session = await issueSessionForUser(user);

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_PASSWORD_CHANGED',
      summaryAr: `قام ${user.fullNameAr} بتغيير كلمة المرور وتحديث الجلسة.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: user.facultyId ?? null,
      req,
    });

    return session;
  }

  static async listDemoAccounts(): Promise<DemoAccountDto[]> {
    const users = await UserModel.find({ isActive: true })
      .populate('facultyId', 'nameAr')
      .sort({ role: 1, createdAt: 1 })
      .lean<
        Array<{
          role: UserRole;
          jobTitleAr: UserJobTitleAr;
          fullNameAr: string;
          email: string;
          facultyId?: { nameAr?: string } | null;
        }>
      >();

    return users.map((user) => ({
      role: user.role,
      jobTitleAr: user.jobTitleAr,
      fullNameAr: user.fullNameAr,
      email: user.email,
      facultyNameAr: user.facultyId?.nameAr ?? null,
    }));
  }

  static async demoLogin(
    email: string,
    req: Request,
  ): Promise<AuthSessionResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await UserModel.findOne({
      email: normalizedEmail,
      isActive: true,
    }).select('+refreshTokenHash');

    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحساب التجريبي المحدد غير متاح.',
      });
    }

    const session = await issueSessionForUser(user);

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_DEMO_LOGIN',
      summaryAr: `تم تسجيل الدخول التجريبي لحساب ${user.fullNameAr} (${user.jobTitleAr}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: user.facultyId ?? null,
      req,
    });

    return session;
  }
}
