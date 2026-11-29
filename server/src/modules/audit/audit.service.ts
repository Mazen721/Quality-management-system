import type { Request } from 'express';
import type { Types } from 'mongoose';
import type { PolymorphicEntityType, UserRole } from '@qms/shared';
import { AuditLogModel } from './audit-log.model.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'refreshtoken',
  'refreshtokenhash',
  'accesstoken',
  'token',
]);

function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) {
    return value ?? null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeAuditValue(entry, depth + 1));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toHexString === 'function') {
      return (obj.toHexString as () => string)();
    }
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(obj)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        continue;
      }
      sanitized[key] = sanitizeAuditValue(entry, depth + 1);
    }
    return sanitized;
  }
  return value;
}

function sanitizeStateSnapshot(
  state: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!state) return null;
  return sanitizeAuditValue(state) as Record<string, unknown>;
}

export interface AuditActorContext {
  id: Types.ObjectId | string | null;
  email: string | null;
  fullNameAr: string;
  role: UserRole | 'ANONYMOUS';
  jobTitleAr: string;
}

export function toAuditActor(actor: {
  objectId?: Types.ObjectId;
  id?: Types.ObjectId | string | null;
  email: string;
  fullNameAr: string;
  role: UserRole;
  jobTitleAr: string;
}): AuditActorContext {
  return {
    id: actor.objectId ?? actor.id ?? null,
    email: actor.email,
    fullNameAr: actor.fullNameAr,
    role: actor.role,
    jobTitleAr: actor.jobTitleAr,
  };
}

export interface RecordAuditParams {
  actor: AuditActorContext;
  action: string;
  summaryAr: string;
  entityType: PolymorphicEntityType;
  entityId: string | Types.ObjectId;
  facultyId?: string | Types.ObjectId | null;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  req?: Request;
}

function extractRequestMeta(req?: Request): {
  ipAddress: string;
  userAgent: string;
} {
  if (!req) {
    return { ipAddress: 'system', userAgent: 'system' };
  }
  const ipAddress = req.ip || req.socket?.remoteAddress || 'unknown';
  const rawAgent = req.get('user-agent') || 'unknown';
  return {
    ipAddress,
    userAgent: rawAgent.slice(0, 500),
  };
}

export class AuditService {
  static async record(params: RecordAuditParams): Promise<void> {
    const { ipAddress, userAgent } = extractRequestMeta(params.req);

    await AuditLogModel.create({
      actorId: params.actor.id ?? null,
      actorEmail: params.actor.email ?? null,
      actorNameAr: params.actor.fullNameAr,
      actorRole: params.actor.role,
      actorJobTitleAr: params.actor.jobTitleAr,
      action: params.action,
      summaryAr: params.summaryAr,
      entityType: params.entityType,
      entityId: String(params.entityId),
      facultyId: params.facultyId ?? null,
      beforeState: sanitizeStateSnapshot(params.beforeState),
      afterState: sanitizeStateSnapshot(params.afterState),
      ipAddress,
      userAgent,
    });
  }
}
