import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { Types } from 'mongoose';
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
import {
  invalidateActorCache,
  type AuthenticatedActor,
} from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, type AuditActorContext } from '../audit/audit.service.js';
import { mapUserToDto, type UserMapperInput } from '../users/user.mapper.js';
import { UserModel, type UserDocument } from '../users/user.model.js';

export const REFRESH_COOKIE_NAME = 'qms_refresh_token';
const BCRYPT_ROUNDS = 10;

// Valid cost-10 bcrypt hash of a random non-credential string. Used to equalize
// login response timing for unknown or disabled accounts.
const DUMMY_PASSWORD_HASH =
  '$2b$10$DzLAqmQlW1lo.9QMw435e.QlpTQ4.5.sL8cC947mN6yhhQ.7ev84S';

const GENERIC_INVALID_CREDENTIALS_AR = 'بيانات الدخول غير صحيحة.';

interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  type: 'refresh';
  // Session-family id. Absent on tokens issued before per-session families
  // existed; those migrate into a family on their first refresh.
  sid?: string;
}

// How long the immediately-previous refresh token of a session stays
// acceptable after rotation. Two tabs (or a tab plus a background refresh)
// presenting the same token at nearly the same moment are legitimate, not
// theft: the first rotates, the second still succeeds inside this window.
const REFRESH_ROTATION_GRACE_MS = 60_000;
// Cap concurrent signed-in devices/browsers per account; oldest evicted.
const MAX_REFRESH_SESSIONS_PER_USER = 10;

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

function extractFacultyObjectId(rawFacultyId: unknown): Types.ObjectId | null {
  if (!rawFacultyId) return null;
  if (rawFacultyId instanceof Types.ObjectId) return rawFacultyId;
  if (typeof rawFacultyId === 'object') {
    const maybeId = (rawFacultyId as { _id?: unknown })._id;
    if (maybeId instanceof Types.ObjectId) return maybeId;
  }
  return null;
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

function signTokens(
  user: {
    _id: UserDocument['_id'];
    role: string;
    tokenVersion: number;
  },
  sessionId: string,
): { accessToken: string; refreshToken: string } {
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
      sid: sessionId,
      jti: crypto.randomUUID(),
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'] },
  );

  return { accessToken, refreshToken };
}

interface IssueSessionOptions {
  updateLastLogin?: boolean;
  extraSet?: Record<string, unknown>;
  // Password change: kill every other session family, keep only the new one.
  replaceAllSessions?: boolean;
}

function buildRefreshSessionEntry(sessionId: string, refreshToken: string) {
  const env = loadEnv();
  const now = new Date();
  return {
    sessionId,
    currentHash: hashToken(refreshToken),
    previousHash: null,
    previousValidUntil: null,
    expiresAt: new Date(
      now.getTime() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
    ),
    lastUsedAt: now,
  };
}

async function issueSessionForUser(
  user: UserDocument,
  options: IssueSessionOptions = {},
): Promise<AuthSessionResult> {
  // Every sign-in gets its OWN session family instead of overwriting a
  // single per-user hash. A second device — or several people sharing one
  // demo account — therefore never invalidates the first sign-in.
  const sessionId = crypto.randomUUID();
  const { accessToken, refreshToken } = signTokens(user, sessionId);
  const entry = buildRefreshSessionEntry(sessionId, refreshToken);
  const updateFields: Record<string, unknown> = {
    // Legacy mirror of the newest hash, kept so pre-family tokens and a
    // rollback to the previous build keep working.
    refreshTokenHash: entry.currentHash,
    ...(options.extraSet ?? {}),
  };

  if (options.updateLastLogin) {
    const now = new Date();
    updateFields.lastLoginAt = now;
    user.lastLoginAt = now;
  }

  if (options.replaceAllSessions) {
    updateFields.refreshSessions = [entry];
    await UserModel.updateOne({ _id: user._id }, { $set: updateFields });
  } else {
    // Drop expired families, then append keeping only the newest N.
    await UserModel.updateOne(
      { _id: user._id },
      { $pull: { refreshSessions: { expiresAt: { $lte: new Date() } } } },
    );
    await UserModel.updateOne(
      { _id: user._id },
      {
        $set: updateFields,
        $push: {
          refreshSessions: {
            $each: [entry],
            $slice: -MAX_REFRESH_SESSIONS_PER_USER,
          },
        },
      },
    );
  }

  return {
    response: {
      accessToken,
      user: mapUserToDto(user as unknown as UserMapperInput),
    },
    refreshToken,
  };
}

function sessionRevokedError(): AppError {
  return new AppError({
    statusCode: 401,
    code: API_ERROR_CODES.SESSION_REVOKED,
    messageAr: 'تم إنهاء الجلسة أو تعطيل الحساب؛ يرجى تسجيل الدخول مجدداً.',
  });
}

export class AuthService {
  static async login(
    input: LoginInput,
    req: Request,
  ): Promise<AuthSessionResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await UserModel.findOne({ email: normalizedEmail })
      .select('+passwordHash +refreshTokenHash')
      .populate('facultyId', 'nameAr code');

    const accountUsable = Boolean(user && user.isActive && user.passwordHash);
    const hashToCompare =
      accountUsable && user ? user.passwordHash : DUMMY_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(input.password, hashToCompare);

    if (!accountUsable || !user || !passwordMatches) {
      let failureSummary =
        'فشل تسجيل الدخول بسبب كلمة مرور غير صحيحة.';
      if (!user) {
        failureSummary =
          'فشل تسجيل الدخول لعدم وجود حساب مطابق للبريد الإلكتروني.';
      } else if (!user.isActive) {
        failureSummary = 'فشل محاولة تسجيل دخول لحساب معطل.';
      }

      await AuditService.record({
        actor: user
          ? buildAuditActorFromUser(user)
          : {
              id: null,
              email: normalizedEmail,
              fullNameAr: 'محاولة دخول غير موثقة',
              role: 'ANONYMOUS',
              jobTitleAr: 'مستخدم غير مصرح',
            },
        action: 'AUTH_LOGIN_FAILED',
        summaryAr: failureSummary,
        entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
        entityId: user ? user._id.toHexString() : normalizedEmail,
        facultyId: user ? extractFacultyObjectId(user.facultyId) : null,
        req,
      });

      throw new AppError({
        statusCode: 401,
        code: API_ERROR_CODES.UNAUTHENTICATED,
        messageAr: GENERIC_INVALID_CREDENTIALS_AR,
      });
    }

    const session = await issueSessionForUser(user, { updateLastLogin: true });

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_LOGIN_SUCCESS',
      summaryAr: `تم تسجيل دخول ${user.fullNameAr} بنجاح.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: extractFacultyObjectId(user.facultyId),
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

    const incomingHash = hashToken(rawRefreshToken);

    // Two attempts: if a concurrent tab rotated the same session between
    // our read and our compare-and-swap, re-read once — the token we hold
    // is then the previous one, still inside the grace window.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const user = await UserModel.findById(payload.sub)
        .select('+refreshTokenHash +refreshSessions')
        .populate('facultyId', 'nameAr code');

      if (!user || !user.isActive || user.tokenVersion !== payload.tokenVersion) {
        throw sessionRevokedError();
      }

      if (!payload.sid) {
        // Token issued before session families existed. Accept it once
        // against the legacy hash and migrate it into its own family, so
        // people signed in before this deploy are not kicked out. A
        // mismatch only rejects this request — another device signing in
        // legitimately overwrites the legacy mirror, and that must not
        // mass-revoke everyone.
        if (!user.refreshTokenHash || user.refreshTokenHash !== incomingHash) {
          throw sessionRevokedError();
        }
        const sessionId = crypto.randomUUID();
        const { accessToken, refreshToken } = signTokens(user, sessionId);
        const entry = buildRefreshSessionEntry(sessionId, refreshToken);
        const migrated = await UserModel.findOneAndUpdate(
          {
            _id: user._id,
            refreshTokenHash: incomingHash,
            tokenVersion: payload.tokenVersion,
            isActive: true,
          },
          {
            $set: { refreshTokenHash: entry.currentHash },
            $push: {
              refreshSessions: {
                $each: [entry],
                $slice: -MAX_REFRESH_SESSIONS_PER_USER,
              },
            },
          },
        );
        if (!migrated) continue;
        return {
          response: {
            accessToken,
            user: mapUserToDto(user as unknown as UserMapperInput),
          },
          refreshToken,
        };
      }

      const session = (user.refreshSessions ?? []).find(
        (entry) => entry.sessionId === payload.sid,
      );
      if (!session) {
        // Unknown/evicted/already-revoked family. Reject only this
        // request; other devices and shared-account users keep working.
        throw sessionRevokedError();
      }

      const now = new Date();
      const isCurrent = session.currentHash === incomingHash;
      const isPreviousWithinGrace =
        session.previousHash === incomingHash &&
        session.previousValidUntil != null &&
        session.previousValidUntil.getTime() > now.getTime();

      if (!isCurrent && !isPreviousWithinGrace) {
        // Validly signed token for a known family, but neither the current
        // token nor the previous one inside its grace window: replay of an
        // old token. Revoke ONLY this family (theft protection) — never
        // the whole account, so other devices/shared demo users survive.
        await UserModel.updateOne(
          { _id: user._id },
          { $pull: { refreshSessions: { sessionId: payload.sid } } },
        );
        throw sessionRevokedError();
      }

      const { accessToken, refreshToken } = signTokens(user, payload.sid);
      const newHash = hashToken(refreshToken);
      // Atomic compare-and-rotate on the exact hashes we just read.
      const rotated = await UserModel.findOneAndUpdate(
        {
          _id: user._id,
          tokenVersion: payload.tokenVersion,
          isActive: true,
          refreshSessions: {
            $elemMatch: {
              sessionId: payload.sid,
              currentHash: session.currentHash,
              previousHash: session.previousHash ?? null,
            },
          },
        },
        {
          $set: {
            refreshTokenHash: newHash,
            'refreshSessions.$[s].currentHash': newHash,
            'refreshSessions.$[s].previousHash': session.currentHash,
            'refreshSessions.$[s].previousValidUntil': new Date(
              now.getTime() + REFRESH_ROTATION_GRACE_MS,
            ),
            'refreshSessions.$[s].lastUsedAt': now,
            'refreshSessions.$[s].expiresAt': new Date(
              now.getTime() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
            ),
          },
        },
        { arrayFilters: [{ 's.sessionId': payload.sid }] },
      );

      if (!rotated) continue;

      return {
        response: {
          accessToken,
          user: mapUserToDto(user as unknown as UserMapperInput),
        },
        refreshToken,
      };
    }

    throw sessionRevokedError();
  }

  static async logout(
    actor: AuthenticatedActor,
    req: Request,
    rawRefreshToken?: string,
  ): Promise<void> {
    // End only this device/browser session family; other signed-in
    // devices (or other people on a shared demo account) stay signed in.
    let sessionId: string | null = null;
    if (rawRefreshToken) {
      try {
        const payload = jwt.verify(
          rawRefreshToken,
          loadEnv().JWT_REFRESH_SECRET,
          { ignoreExpiration: true },
        ) as RefreshTokenPayload;
        if (payload.sub === actor.id && payload.sid) {
          sessionId = payload.sid;
        }
      } catch {
        sessionId = null;
      }
    }

    if (sessionId) {
      await UserModel.updateOne(
        { _id: actor.objectId },
        { $pull: { refreshSessions: { sessionId } } },
      );
    } else {
      // Legacy token without a family: clear the legacy mirror only.
      await UserModel.updateOne(
        { _id: actor.objectId },
        { $set: { refreshTokenHash: null } },
      );
    }
    invalidateActorCache(actor.objectId.toHexString());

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
    const user = await UserModel.findById(actor.objectId)
      .select('+passwordHash +refreshTokenHash')
      .populate('facultyId', 'nameAr code');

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

    const passwordHash = await bcrypt.hash(input.newPassword, BCRYPT_ROUNDS);
    user.passwordHash = passwordHash;
    user.tokenVersion += 1;

    const session = await issueSessionForUser(user, {
      updateLastLogin: true,
      replaceAllSessions: true,
      extraSet: { passwordHash, tokenVersion: user.tokenVersion },
    });
    invalidateActorCache(user._id.toHexString());

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_PASSWORD_CHANGED',
      summaryAr: `قام ${user.fullNameAr} بتغيير كلمة المرور وتحديث الجلسة.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: extractFacultyObjectId(user.facultyId),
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
    })
      .select('+refreshTokenHash')
      .populate('facultyId', 'nameAr code');

    if (!user) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحساب التجريبي المحدد غير متاح.',
      });
    }

    const session = await issueSessionForUser(user, { updateLastLogin: true });

    await AuditService.record({
      actor: buildAuditActorFromUser(user),
      action: 'AUTH_DEMO_LOGIN',
      summaryAr: `تم تسجيل الدخول التجريبي لحساب ${user.fullNameAr} (${user.jobTitleAr}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.AUTH,
      entityId: user._id.toHexString(),
      facultyId: extractFacultyObjectId(user.facultyId),
      req,
    });

    return session;
  }
}
