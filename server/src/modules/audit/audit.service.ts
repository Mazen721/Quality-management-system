import type { Request } from 'express';
import mongoose, { type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_LABELS_AR,
  USER_ROLE_LABELS_AR,
  type AuditLogDto,
  type AuditLogListQuery,
  type PolymorphicEntityType,
  type UserRole,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { escapeRegex } from '../../utils/regex.js';
import { ExcelReportBuilder } from '../reports/excel-report.builder.js';
import { PdfReportRenderer } from '../reports/pdf-report.renderer.js';
import { formatReportDate, normalizeEndOfDay } from '../reports/report-types.js';
import { AuditLogModel, type AuditLogRaw } from './audit-log.model.js';

const REDACTED_VALUE = '[REDACTED]';
const MAX_SNAPSHOT_STRING_LENGTH = 300;
const MAX_SNAPSHOT_ARRAY_ITEMS = 50;
const MAX_SNAPSHOT_KEYS = 100;
const MAX_SNAPSHOT_BYTES = 4000;
const AUDIT_LIST_PROJECTION = { beforeState: 0, afterState: 0 } as const;

function isSensitiveAuditKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (
    normalized === 'token' ||
    normalized.endsWith('token') ||
    normalized.endsWith('tokenhash')
  ) {
    return true;
  }
  return (
    normalized.includes('password') ||
    normalized.includes('secret') ||
    normalized.includes('apikey') ||
    normalized.includes('privatekey') ||
    normalized === 'authorization' ||
    normalized === 'cookie' ||
    normalized === 'setcookie' ||
    normalized === 'smtppass'
  );
}

function sanitizeAuditValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (depth > 5 || value === null || value === undefined) {
    return value ?? null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return value.length > MAX_SNAPSHOT_STRING_LENGTH
      ? `${value.slice(0, MAX_SNAPSHOT_STRING_LENGTH)}…[TRUNCATED]`
      : value;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    const limited = value.slice(0, MAX_SNAPSHOT_ARRAY_ITEMS);
    const sanitizedArray = limited.map((entry) =>
      sanitizeAuditValue(entry, depth + 1, seen),
    );
    if (value.length > MAX_SNAPSHOT_ARRAY_ITEMS) {
      sanitizedArray.push(`[+${value.length - MAX_SNAPSHOT_ARRAY_ITEMS} MORE]`);
    }
    return sanitizedArray;
  }

  const obj = value as Record<string, unknown>;
  if (typeof obj.toHexString === 'function') {
    return (obj.toHexString as () => string)();
  }
  const plainObj =
    typeof obj.toObject === 'function'
      ? (obj.toObject() as Record<string, unknown>)
      : obj;

  const sanitized: Record<string, unknown> = {};
  const entries = Object.entries(plainObj);
  for (const [key, entry] of entries.slice(0, MAX_SNAPSHOT_KEYS)) {
    sanitized[key] = isSensitiveAuditKey(key)
      ? REDACTED_VALUE
      : sanitizeAuditValue(entry, depth + 1, seen);
  }
  if (entries.length > MAX_SNAPSHOT_KEYS) {
    sanitized._truncatedKeys = entries.length - MAX_SNAPSHOT_KEYS;
  }
  return sanitized;
}

function compactStateSnapshot(
  sanitized: Record<string, unknown>,
): Record<string, unknown> {
  let serialized: string;
  try {
    serialized = JSON.stringify(sanitized);
  } catch {
    return { _truncated: true, summary: '[UNSERIALIZABLE]' };
  }
  if (serialized.length <= MAX_SNAPSHOT_BYTES) {
    return sanitized;
  }

  const compact: Record<string, unknown> = {
    _truncated: true,
    _originalBytes: serialized.length,
  };
  let used = JSON.stringify(compact).length;
  const entries = Object.entries(sanitized);
  for (const [key, entry] of entries) {
    let value: unknown = entry;
    let valueJson: string;
    try {
      valueJson = JSON.stringify(entry);
    } catch {
      valueJson = '"[[UNSERIALIZABLE]]"';
    }
    if (valueJson.length > 240) {
      value = `${valueJson.slice(0, 240)}…[TRUNCATED]`;
      valueJson = JSON.stringify(value);
    }
    if (used + key.length + valueJson.length + 4 > MAX_SNAPSHOT_BYTES) break;
    compact[key] = value;
    used += key.length + valueJson.length + 4;
  }
  return compact;
}

export function sanitizeStateSnapshot(
  state: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!state) return null;
  const sanitized = sanitizeAuditValue(state) as Record<string, unknown>;
  return compactStateSnapshot(sanitized);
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
  // Pre-extracted request metadata (outbox jobs run after the response,
  // when the original request object may no longer exist).
  requestMeta?: { ipAddress: string; userAgent: string };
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
    const { ipAddress, userAgent } =
      params.requestMeta ?? extractRequestMeta(params.req);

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

  static async listAuditLogs(
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLogDto[]; meta: PaginationMeta }> {
    const filter = buildAuditFilter(query);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [docs, total] = await Promise.all([
      AuditLogModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .select(AUDIT_LIST_PROJECTION)
        .lean<AuditLogRaw[]>(),
      AuditLogModel.countDocuments(filter),
    ]);

    return {
      items: docs.map(mapAuditLogToDto),
      meta: buildPaginationMeta(page, limit, total),
    };
  }

  static async getAuditLog(id: string): Promise<AuditLogDto> {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'قيد سجل التدقيق المطلوب غير موجود.',
      });
    }
    const doc = await AuditLogModel.findById(id).lean<AuditLogRaw>();
    if (!doc) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'قيد سجل التدقيق المطلوب غير موجود.',
      });
    }
    return mapAuditLogToDto(doc);
  }

  static async exportAuditLogs(
    actor: AuthenticatedActor,
    query: AuditLogListQuery,
    format: 'excel' | 'pdf',
  ): Promise<Buffer> {
    const filter = buildAuditFilter(query);
    const docs = await AuditLogModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(500)
      .select(AUDIT_LIST_PROJECTION)
      .lean<AuditLogRaw[]>();

    const payload = {
      titleAr: 'سجل التدقيق المؤسسي غير القابل للتعديل',
      filterSummaryAr: buildAuditFilterSummaryAr(query),
      generatedByAr: `${actor.fullNameAr} (${actor.jobTitleAr})`,
      generatedAt: new Date(),
      rows: docs.map(mapAuditLogToDto),
    };

    return format === 'excel'
      ? ExcelReportBuilder.buildAuditLogsWorkbook(payload)
      : PdfReportRenderer.renderAuditLogsPdf(payload);
  }
}

function buildAuditFilter(query: AuditLogListQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (query.actorId) {
    filter.actorId = new mongoose.Types.ObjectId(query.actorId);
  }
  if (query.actorSearch) {
    const regex = new RegExp(escapeRegex(query.actorSearch), 'i');
    filter.$or = [{ actorNameAr: regex }, { actorEmail: regex }];
  }
  if (query.actorRole) {
    filter.actorRole = query.actorRole;
  }
  if (query.actorJobTitleAr) {
    filter.actorJobTitleAr = query.actorJobTitleAr;
  }
  if (query.action) {
    filter.action = new RegExp(escapeRegex(query.action), 'i');
  }
  if (query.entityType) {
    filter.entityType = query.entityType;
  }
  if (query.entityId) {
    filter.entityId = query.entityId;
  }
  if (query.facultyId) {
    filter.facultyId = new mongoose.Types.ObjectId(query.facultyId);
  }
  if (query.fromDate || query.toDate) {
    const range: Record<string, Date> = {};
    if (query.fromDate) range.$gte = query.fromDate;
    if (query.toDate) range.$lte = normalizeEndOfDay(query.toDate);
    filter.createdAt = range;
  }

  return filter;
}

function buildAuditFilterSummaryAr(query: AuditLogListQuery): string {
  const parts: string[] = [];
  if (query.actorSearch) parts.push(`المنفذ: ${query.actorSearch}`);
  if (query.actorRole) {
    const label =
      query.actorRole === 'ANONYMOUS'
        ? 'مستخدم غير مسجل'
        : USER_ROLE_LABELS_AR[query.actorRole];
    parts.push(`الدور: ${label}`);
  }
  if (query.actorJobTitleAr) parts.push(`المسمى: ${query.actorJobTitleAr}`);
  if (query.action) parts.push(`الإجراء: ${query.action}`);
  if (query.entityType) {
    parts.push(`الكيان: ${POLYMORPHIC_ENTITY_LABELS_AR[query.entityType]}`);
  }
  if (query.fromDate) parts.push(`من: ${formatReportDate(query.fromDate)}`);
  if (query.toDate) parts.push(`إلى: ${formatReportDate(query.toDate)}`);
  return parts.length > 0 ? parts.join(' | ') : 'جميع القيود التوثيقية';
}

function mapAuditLogToDto(doc: AuditLogRaw): AuditLogDto {
  return {
    id: doc._id.toHexString(),
    actorId: doc.actorId ? doc.actorId.toHexString() : null,
    actorEmail: doc.actorEmail ?? null,
    actorNameAr: doc.actorNameAr,
    actorRole: doc.actorRole as UserRole | 'ANONYMOUS',
    actorJobTitleAr: doc.actorJobTitleAr,
    action: doc.action,
    summaryAr: doc.summaryAr,
    entityType: doc.entityType as PolymorphicEntityType,
    entityId: doc.entityId,
    facultyId: doc.facultyId ? doc.facultyId.toHexString() : null,
    beforeState: (doc.beforeState as Record<string, unknown> | null) ?? null,
    afterState: (doc.afterState as Record<string, unknown> | null) ?? null,
    ipAddress: doc.ipAddress,
    userAgent: doc.userAgent,
    createdAt: doc.createdAt.toISOString(),
  };
}
