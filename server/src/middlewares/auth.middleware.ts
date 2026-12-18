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

interface CachedActorEntry {
  actor: AuthenticatedActor;
  tokenVersion: number;
  expiresAt: number;
}

const ACTOR_CACHE_TTL_MS = 20_000;
const ACTOR_CACHE_MAX_ENTRIES = 5_000;
const actorCache = new Map<string, CachedActorEntry>();
// Bumped on every invalidation. A request that started its DB read before a
// security change (password/role/deactivation) must not re-populate the
// cache with the stale row it read after the invalidation already ran.
const actorCacheGenerations = new Map<string, number>();
let actorCacheGlobalGeneration = 0;

function cacheGeneration(userId: string): string {
  return `${actorCacheGlobalGeneration}:${actorCacheGenerations.get(userId) ?? 0}`;
}

/**
 * Invalidate one or all cached actors. Called after every security-relevant
 * user mutation (password change/reset, deactivation, role/faculty change,
 * logout, session revocation) so the change takes effect immediately
 * instead of after the cache TTL.
 */
export function invalidateActorCache(userId?: string): void {
  if (userId) {
    actorCache.delete(userId);
    actorCacheGenerations.set(
      userId,
      (actorCacheGenerations.get(userId) ?? 0) + 1,
    );
    return;
  }
  actorCache.clear();
  actorCacheGlobalGeneration += 1;
}

function getCachedActor(userId: string): CachedActorEntry | null {
  const entry = actorCache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    actorCache.delete(userId);
    return null;
  }
  return entry;
}

function setCachedActor(
  userId: string,
  actor: AuthenticatedActor,
  tokenVersion: number,
  generationAtReadStart: string,
): void {
  // A security mutation invalidated this user while our DB read was in
  // flight: the row we hold may predate it, so do not cache it.
  if (cacheGeneration(userId) !== generationAtReadStart) return;
  if (actorCache.size >= ACTOR_CACHE_MAX_ENTRIES) {
    const oldestKey = actorCache.keys().next().value as string | undefined;
    if (oldestKey) actorCache.delete(oldestKey);
  }
  actorCache.set(userId, {
    actor,
    tokenVersion,
    expiresAt: Date.now() + ACTOR_CACHE_TTL_MS,
  });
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

    const cached = getCachedActor(decoded.sub);
    if (cached && cached.tokenVersion === decoded.tokenVersion) {
      req.actor = cached.actor;
      next();
      return;
    }
    // Token-version mismatch with the cache is NOT proof of revocation:
    // after a password change the fresh token carries the new version
    // while another instance may still cache the old one. Fall through to
    // the DB, which is the source of truth, instead of rejecting a valid
    // sign-in for the rest of the cache TTL.
    if (cached) actorCache.delete(decoded.sub);
    const generationAtReadStart = cacheGeneration(decoded.sub);

    const user = await UserModel.findById(decoded.sub)
      .select(
        'email fullNameAr role jobTitleAr facultyId isActive tokenVersion',
      )
      .lean();

    if (!user || !user.isActive || user.tokenVersion !== decoded.tokenVersion) {
      actorCache.delete(decoded.sub);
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

    const actor: AuthenticatedActor = {
      id: user._id.toHexString(),
      objectId: user._id,
      email: user.email,
      fullNameAr: user.fullNameAr,
      role: user.role as UserRole,
      jobTitleAr: user.jobTitleAr as UserJobTitleAr,
      facultyId: facultyObjectId ? facultyObjectId.toHexString() : null,
      facultyObjectId,
    };
    setCachedActor(decoded.sub, actor, user.tokenVersion, generationAtReadStart);
    req.actor = actor;

    next();
  } catch (err) {
    next(err);
  }
}
