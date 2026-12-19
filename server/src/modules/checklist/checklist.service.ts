import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import type { Request, Response } from 'express';
import mongoose, { type Types } from 'mongoose';
import {
  ALLOWED_FILE_FORMATS,
  API_ERROR_CODES,
  CHECKLIST_DOCUMENT_MAX_MB,
  CHECKLIST_FILE_FORMATS,
  CHECKLIST_ITEM_KEYS,
  CHECKLIST_ITEM_TYPES,
  CHECKLIST_STATUSES,
  CHECKLIST_VERSION_OUTCOMES,
  checklistDeadlineToDate,
  defaultChecklistYears,
  CHECKLIST_TEMPLATE,
  CHECKLIST_VIDEO_MAX_MB,
  POLYMORPHIC_ENTITY_TYPES,
  USER_ROLES,
  type ChecklistCountsDto,
  type ChecklistDirectUploadCompleteInput,
  type ChecklistDirectUploadIntentDto,
  type ChecklistDirectUploadIntentInput,
  type ChecklistFacultyPageDto,
  type ChecklistFileUrlDto,
  type ChecklistFileFormat,
  type AddChecklistItemInput,
  type ChecklistHomeDto,
  type ChecklistItemDto,
  type ChecklistItemEditResultDto,
  type ChecklistItemScope,
  type ChecklistItemType,
  type ChecklistSlotDto,
  type ChecklistVersionDto,
  type ChecklistVersionOutcome,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import {
  getStorageProvider,
  getStorageProviderByName,
} from '../../providers/storage/storage.provider.js';
import { validateUploadedFileBuffer } from '../../providers/storage/file-validator.js';
import { AppError } from '../../utils/app-error.js';
import { toAuditActor } from '../audit/audit.service.js';
import {
  FacultyModel,
  type FacultyRaw,
} from '../hierarchy/faculty.model.js';
import {
  ProgramModel,
  type ProgramRaw,
} from '../hierarchy/program.model.js';
import {
  auditOutboxJob,
  enqueueOutboxJobs,
  type OutboxJobInput,
} from '../outbox/outbox.service.js';
import {
  ChecklistFileVersionModel,
  type ChecklistFileVersionRaw,
} from './checklist-file-version.model.js';
import {
  ChecklistSlotModel,
  type ChecklistSlotDocument,
  type ChecklistSlotRaw,
} from './checklist-slot.model.js';
import {
  ChecklistItemModel,
  type ChecklistItemDocument,
  type ChecklistItemRaw,
} from './checklist-item.model.js';
import { ChecklistSyncStateModel } from './checklist-sync-state.model.js';
import { sweepChecklistDeadlineReminders } from './checklist-reminders.service.js';
import { ChecklistVersionReviewModel } from './checklist-version-review.model.js';
import { logger } from '../../utils/logger.js';
import { UserModel } from '../users/user.model.js';

/**
 * 002-simplify service.
 *
 * Reads never lazily mutate slots. A tiny persisted sync-state row tells reads
 * whether a one-time bootstrap is needed after upgrade; hierarchy writes sync
 * the affected faculty immediately with a single unordered bulkWrite.
 */

const CHECKLIST_SYNC_VERSION = 2;

/** Derived from template content — no manual version bump to forget. */
export const CHECKLIST_TEMPLATE_HASH = createHash('sha256')
  // The suffix forces one re-bootstrap after the item-definitions round
  // so existing faculties get their per-faculty item rows materialised.
  .update(JSON.stringify(CHECKLIST_TEMPLATE) + ':items-v1')
  .digest('hex')
  .slice(0, 32);
const CHECKLIST_SYNC_STATE_ID = 'slots';

interface SlotSeed {
  facultyId: Types.ObjectId | null;
  programId: Types.ObjectId | null;
  itemKey: string;
  subKey: string;
  groupNumber: number;
  groupTitleAr: string;
  titleAr: string;
  sortOrder: number;
  fileKind: 'document' | 'video';
  countedInPercentage: boolean;
}

/**
 * Materialise the template items as per-faculty definitions the first
 * time a faculty is seen (existing faculties and brand-new ones alike).
 * Once definitions exist they are the source of truth: centre renames
 * and removals are never overwritten by a later sync.
 */
export async function ensureChecklistItemDefinitions(
  facultyId: Types.ObjectId,
): Promise<ChecklistItemRaw[]> {
  const existing = await ChecklistItemModel.find({ facultyId })
    .sort({ sortOrder: 1 })
    .lean<ChecklistItemRaw[]>();
  if (existing.length > 0) return existing;

  const definitions = CHECKLIST_TEMPLATE.filter(
    (item) => !item.isUniversityPlan,
  ).map((item) => ({
    facultyId,
    itemKey: item.itemKey as string,
    titleAr: item.titleAr,
    itemType: item.isProgramItem
      ? CHECKLIST_ITEM_TYPES.PROGRAM
      : item.subLabels.length > 0
        ? CHECKLIST_ITEM_TYPES.YEARLY
        : CHECKLIST_ITEM_TYPES.SINGLE,
    years: [...item.subLabels],
    fileKind: item.fileKind,
    groupNumber: item.groupNumber,
    sortOrder: item.groupNumber * 100,
    isActive: true,
    isTemplate: true,
  }));
  try {
    await ChecklistItemModel.insertMany(definitions, { ordered: false });
  } catch {
    // A concurrent first sync may have inserted them; the unique index
    // kept us consistent either way.
  }
  return ChecklistItemModel.find({ facultyId })
    .sort({ sortOrder: 1 })
    .lean<ChecklistItemRaw[]>();
}

function buildFacultySlotSeeds(
  facultyId: Types.ObjectId,
  programs: readonly ProgramRaw[],
  items: readonly ChecklistItemRaw[],
): SlotSeed[] {
  const seeds: SlotSeed[] = [];
  for (const item of items) {
    if (!item.isActive) continue;
    const base = {
      facultyId,
      itemKey: item.itemKey,
      groupNumber: item.groupNumber,
      groupTitleAr: item.titleAr,
      fileKind: item.fileKind as 'document' | 'video',
      countedInPercentage: true,
    };
    if (item.itemType === CHECKLIST_ITEM_TYPES.PROGRAM) {
      programs.forEach((program, index) => {
        seeds.push({
          ...base,
          programId: program._id,
          subKey: program._id.toHexString(),
          titleAr: program.nameAr,
          sortOrder: item.sortOrder + index,
        });
      });
    } else if (item.itemType === CHECKLIST_ITEM_TYPES.YEARLY) {
      item.years.forEach((label, index) => {
        seeds.push({
          ...base,
          programId: null,
          subKey: label,
          titleAr: label,
          sortOrder: item.sortOrder + index,
        });
      });
    } else {
      seeds.push({
        ...base,
        programId: null,
        subKey: '',
        titleAr: item.titleAr,
        sortOrder: item.sortOrder,
      });
    }
  }
  return seeds;
}

async function upsertSlotSeeds(seeds: readonly SlotSeed[]): Promise<void> {
  if (seeds.length === 0) return;
  const operations = seeds.map((seed) => ({
    updateOne: {
      filter: {
        facultyId: seed.facultyId,
        itemKey: seed.itemKey,
        subKey: seed.subKey,
      },
      update: {
        $setOnInsert: {
          facultyId: seed.facultyId,
          programId: seed.programId,
          itemKey: seed.itemKey,
          subKey: seed.subKey,
          groupNumber: seed.groupNumber,
          fileKind: seed.fileKind,
          countedInPercentage: seed.countedInPercentage,
          status: CHECKLIST_STATUSES.MISSING,
          currentVersionId: null,
          approvedVersionId: null,
          reviewNoteAr: null,
          reviewNoteAt: null,
          reviewNoteById: null,
          lastUploadedAt: null,
        },
        // Keep labels/order current (e.g. program renamed) without ever
        // touching status, files, or notes.
        $set: {
          titleAr: seed.titleAr,
          groupTitleAr: seed.groupTitleAr,
          sortOrder: seed.sortOrder,
          isActive: true,
        },
      },
      upsert: true,
    },
  }));
  await ChecklistSlotModel.bulkWrite(operations, { ordered: false });
}

async function markChecklistSyncComplete(): Promise<void> {
  await ChecklistSyncStateModel.updateOne(
    { _id: CHECKLIST_SYNC_STATE_ID },
    { $set: { version: CHECKLIST_SYNC_VERSION, templateHash: CHECKLIST_TEMPLATE_HASH } },
    { upsert: true },
  );
}

export async function ensureUniversityPlanSlot(): Promise<void> {
  const item = CHECKLIST_TEMPLATE[0];
  await upsertSlotSeeds([
    {
      facultyId: null,
      programId: null,
      itemKey: item.itemKey,
      subKey: '',
      groupNumber: item.groupNumber,
      groupTitleAr: item.titleAr,
      titleAr: item.titleAr,
      sortOrder: item.groupNumber * 100,
      fileKind: 'document',
      countedInPercentage: false,
    },
  ]);
}

export async function ensureChecklistSlotsForFaculty(
  facultyId: Types.ObjectId,
): Promise<void> {
  const [programs, items] = await Promise.all([
    ProgramModel.find({ facultyId, isActive: true })
      .sort({ nameAr: 1 })
      .lean<ProgramRaw[]>(),
    ensureChecklistItemDefinitions(facultyId),
  ]);
  const seeds = buildFacultySlotSeeds(facultyId, programs, items);
  await upsertSlotSeeds(seeds);

  // Removed items: hide + uncount their slots, keep files/statuses so
  // restoring the item brings everything back exactly as it was.
  const activeItemKeys = items.filter((i) => i.isActive).map((i) => i.itemKey);
  await ChecklistSlotModel.updateMany(
    {
      facultyId,
      countedInPercentage: true,
      itemKey: { $nin: activeItemKeys },
      isActive: true,
    },
    { $set: { isActive: false } },
  );
  // Slots of deactivated/removed programs under any program item.
  const activeProgramIds = programs.map((p) => p._id);
  for (const item of items) {
    if (!item.isActive || item.itemType !== CHECKLIST_ITEM_TYPES.PROGRAM) {
      continue;
    }
    await ChecklistSlotModel.updateMany(
      {
        facultyId,
        itemKey: item.itemKey,
        programId: { $nin: activeProgramIds },
        isActive: true,
      },
      { $set: { isActive: false } },
    );
  }
}

export async function ensureAllChecklistSlots(): Promise<void> {
  await ensureUniversityPlanSlot();
  const faculties = await FacultyModel.find({ isActive: true })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>();
  for (const faculty of faculties) {
    await ensureChecklistSlotsForFaculty(faculty._id);
  }
  await markChecklistSyncComplete();
}

let checklistBootstrapInFlight: Promise<void> | null = null;

/**
 * Lightweight read-path guard: one tiny read in steady state, zero writes.
 * Only runs the one-time bootstrap when the sync version is absent/stale.
 */
export async function ensureChecklistBootstrap(): Promise<void> {
  const state = await ChecklistSyncStateModel.findById(CHECKLIST_SYNC_STATE_ID)
    .select('version templateHash')
    .lean<{ version: number; templateHash?: string | null } | null>();
  if (state?.templateHash === CHECKLIST_TEMPLATE_HASH) {
    return;
  }
  if (!checklistBootstrapInFlight) {
    checklistBootstrapInFlight = (async () => {
      try {
        const current = await ChecklistSyncStateModel.findById(
          CHECKLIST_SYNC_STATE_ID,
        )
          .select('version templateHash')
          .lean<{ version: number; templateHash?: string | null } | null>();
        if (current?.templateHash === CHECKLIST_TEMPLATE_HASH) {
          return;
        }
        await ensureAllChecklistSlots();
      } finally {
        checklistBootstrapInFlight = null;
      }
    })();
  }
  await checklistBootstrapInFlight;
}

/**
 * Faculty/program hard-delete: empty auto-created slots must not block it,
 * but a slot with an uploaded file is history and does. Throws 409 when
 * filed slots exist; otherwise removes the empty slots.
 */
export async function prepareChecklistSlotsForDeletion(params: {
  facultyId?: Types.ObjectId;
  programId?: Types.ObjectId;
}): Promise<void> {
  const filter = params.facultyId
    ? { facultyId: params.facultyId }
    : { programId: params.programId };
  const filed = await ChecklistSlotModel.countDocuments({
    ...filter,
    currentVersionId: { $ne: null },
  });
  if (filed > 0) {
    throw new AppError({
      statusCode: 409,
      code: API_ERROR_CODES.ENTITY_HAS_HISTORY,
      messageAr:
        'لا يمكن الحذف لوجود ملفات مرفوعة في بنود ملف الكلية؛ يرجى التعطيل بدلاً من الحذف.',
    });
  }
  await ChecklistSlotModel.deleteMany(filter);
  if (params.facultyId) {
    await ChecklistItemModel.deleteMany({ facultyId: params.facultyId });
  }
}

export function computeChecklistCounts(
  slots: ReadonlyArray<{ status: string; countedInPercentage: boolean }>,
): ChecklistCountsDto {
  const counted = slots.filter((s) => s.countedInPercentage);
  const approved = counted.filter(
    (s) => s.status === CHECKLIST_STATUSES.APPROVED,
  ).length;
  const waitingReview = counted.filter(
    (s) => s.status === CHECKLIST_STATUSES.WAITING_REVIEW,
  ).length;
  const needsModification = counted.filter(
    (s) => s.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION,
  ).length;
  const missing = counted.filter(
    (s) => s.status === CHECKLIST_STATUSES.MISSING,
  ).length;
  const total = counted.length;
  return {
    total,
    approved,
    uploaded: total - missing,
    waitingReview,
    needsModification,
    missing,
    percentage: total === 0 ? 0 : Math.round((approved / total) * 100),
  };
}

function normalizeUploadedFilename(rawFilename: string): string {
  const trimmed = rawFilename.trim();
  if (!trimmed) return 'document';
  const hasArabic = /[\u0600-\u06FF]/.test(trimmed);
  const isLatin1Range = [...trimmed].every((ch) => ch.charCodeAt(0) <= 0xff);
  if (!hasArabic && isLatin1Range) {
    const decoded = Buffer.from(trimmed, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD') && /[\u0600-\u06FF]/.test(decoded)) {
      return decoded.slice(0, 255);
    }
  }
  return trimmed.slice(0, 255);
}

function forbidden(messageAr: string): AppError {
  return new AppError({
    statusCode: 403,
    code: API_ERROR_CODES.FORBIDDEN_SCOPE,
    messageAr,
  });
}

export function assertCanViewFaculty(
  actor: AuthenticatedActor,
  facultyId: Types.ObjectId,
): void {
  if (
    actor.role === USER_ROLES.CENTER_ADMIN ||
    actor.role === USER_ROLES.REVIEWER
  ) {
    return;
  }
  if (
    actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
    actor.facultyObjectId?.equals(facultyId)
  ) {
    return;
  }
  if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    throw forbidden('تقدر تشوف ملف كليتك بس، مش ملفات الكليات التانية.');
  }
  throw forbidden('صفحة ملف الكلية متاحة للمركز ومدير وحدة الجودة بالكلية.');
}

export async function loadFacultyOr404(
  facultyId: string,
): Promise<FacultyRaw & { _id: Types.ObjectId }> {
  if (!mongoose.isValidObjectId(facultyId)) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الكلية المطلوبة غير موجودة.',
    });
  }
  const faculty = await FacultyModel.findById(facultyId).lean<
    FacultyRaw & { _id: Types.ObjectId }
  >();
  if (!faculty) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الكلية المطلوبة غير موجودة.',
    });
  }
  return faculty;
}

async function loadSlotOr404(slotId: string): Promise<ChecklistSlotDocument> {
  if (!mongoose.isValidObjectId(slotId)) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'البند المطلوب غير موجود في ملف الكلية.',
    });
  }
  const slot = await ChecklistSlotModel.findById(slotId);
  if (!slot || !slot.isActive) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'البند المطلوب غير موجود في ملف الكلية.',
    });
  }
  return slot;
}

async function assertFacultyActiveForSlotMutation(
  slot: Pick<ChecklistSlotRaw, 'facultyId'>,
): Promise<void> {
  if (!slot.facultyId) return;
  const faculty = await FacultyModel.findById(slot.facultyId)
    .select('isActive')
    .lean<{ _id: Types.ObjectId; isActive: boolean }>();
  if (!faculty) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الكلية المطلوبة غير موجودة.',
    });
  }
  if (!faculty.isActive) {
    throw new AppError({
      statusCode: 409,
      code: API_ERROR_CODES.STATE_CONFLICT,
      messageAr:
        'الكلية موقوفة حاليًا؛ لا يمكن تعديل ملف الكلية أو اعتماد بنوده إلا بعد إعادة تفعيلها.',
    });
  }
}

interface UploaderSummary {
  _id: Types.ObjectId;
  fullNameAr: string;
}

type VersionWithUploader = Omit<ChecklistFileVersionRaw, 'uploadedById'> & {
  uploadedById: Types.ObjectId | UploaderSummary | null;
};

function populatedUploaderName(
  value: Types.ObjectId | UploaderSummary | null,
): string | null {
  if (
    value &&
    typeof value === 'object' &&
    'fullNameAr' in value &&
    typeof value.fullNameAr === 'string'
  ) {
    return value.fullNameAr;
  }
  return null;
}

async function mapSlotsToDto(
  slots: readonly ChecklistSlotRaw[],
): Promise<ChecklistSlotDto[]> {
  const versionIds = slots
    .map((s) => s.currentVersionId)
    .filter((id): id is Types.ObjectId => Boolean(id));
  const versions = versionIds.length
    ? await ChecklistFileVersionModel.find({ _id: { $in: versionIds } })
        .select(
          'versionNumber originalFilename fileFormat byteSize createdAt uploadNoteAr uploadedById',
        )
        .populate('uploadedById', 'fullNameAr')
        .lean<VersionWithUploader[]>()
    : [];
  const versionById = new Map(versions.map((v) => [v._id.toHexString(), v]));
  const versionCounts = slots.length
    ? await ChecklistFileVersionModel.aggregate<{
        _id: Types.ObjectId;
        count: number;
      }>([
        { $match: { slotId: { $in: slots.map((slot) => slot._id) } } },
        { $group: { _id: '$slotId', count: { $sum: 1 } } },
      ])
    : [];
  const versionCountBySlotId = new Map(
    versionCounts.map((row) => [row._id.toHexString(), row.count]),
  );
  // Optional per-item deadlines, keyed by faculty + itemKey.
  const facultyIds = [
    ...new Map(
      slots
        .filter((slot) => slot.facultyId)
        .map((slot) => [slot.facultyId!.toHexString(), slot.facultyId!]),
    ).values(),
  ];
  const deadlineItems = facultyIds.length
    ? await ChecklistItemModel.find({
        facultyId: { $in: facultyIds },
        deadlineAt: { $ne: null },
      })
        .select('facultyId itemKey deadlineAt')
        .lean<ChecklistItemRaw[]>()
    : [];
  const deadlineByItem = new Map(
    deadlineItems.map((item) => [
      `${item.facultyId.toHexString()}|${item.itemKey}`,
      item.deadlineAt ? new Date(item.deadlineAt).toISOString() : null,
    ]),
  );

  return slots.map((slot) => {
    const version = slot.currentVersionId
      ? versionById.get(slot.currentVersionId.toHexString())
      : undefined;
    const isUniversityPlan = !slot.countedInPercentage;
    return {
      id: slot._id.toHexString(),
      facultyId: slot.facultyId ? slot.facultyId.toHexString() : null,
      programId: slot.programId ? slot.programId.toHexString() : null,
      itemKey: slot.itemKey,
      subKey: slot.subKey,
      groupNumber: slot.groupNumber,
      groupTitleAr: slot.groupTitleAr,
      titleAr: slot.titleAr,
      isSubSlot: slot.subKey !== '',
      fileKind: slot.fileKind as 'document' | 'video',
      countedInPercentage: slot.countedInPercentage,
      isUniversityPlan,
      status: slot.status as ChecklistSlotDto['status'],
      currentVersion: version
        ? {
            id: version._id.toHexString(),
            versionNumber: version.versionNumber,
            originalFilename: version.originalFilename,
            fileFormat: version.fileFormat as ChecklistFileFormat,
            byteSize: version.byteSize,
            uploadedAt: version.createdAt.toISOString(),
            uploadedByNameAr: populatedUploaderName(version.uploadedById),
            uploadNoteAr: version.uploadNoteAr ?? null,
          }
        : null,
      reviewNoteAr: slot.reviewNoteAr ?? null,
      reviewNoteAt: slot.reviewNoteAt ? slot.reviewNoteAt.toISOString() : null,
      deadlineAt: slot.facultyId
        ? (deadlineByItem.get(
            `${slot.facultyId.toHexString()}|${slot.itemKey}`,
          ) ?? null)
        : null,
      versionCount: versionCountBySlotId.get(slot._id.toHexString()) ?? 0,
      updatedAt: slot.updatedAt.toISOString(),
    };
  });
}

function slotDisplayTitle(slot: ChecklistSlotRaw): string {
  return slot.subKey
    ? `${slot.groupTitleAr} — ${slot.titleAr}`
    : slot.titleAr;
}

async function validateChecklistFile(params: {
  slot: ChecklistSlotRaw;
  buffer: Buffer;
  originalFilename: string;
  /** Full asset size when `buffer` is only a prefix (streamed video). */
  actualByteSize?: number;
}): Promise<{
  fileFormat: ChecklistFileFormat;
  extension: string;
  mimeType: string;
}> {
  const { slot, buffer, originalFilename } = params;
  const actualByteSize = params.actualByteSize ?? buffer.byteLength;
  if (actualByteSize === 0 || buffer.byteLength === 0) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: 'الملف المرفق فارغ ولا يحتوي على بيانات.',
    });
  }

  if (slot.fileKind === 'video') {
    const maxBytes = CHECKLIST_VIDEO_MAX_MB * 1024 * 1024;
    if (actualByteSize > maxBytes) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr: `حجم الفيديو يتجاوز الحد الأقصى المسموح (${CHECKLIST_VIDEO_MAX_MB} ميجابايت).`,
      });
    }
    // MP4: bytes 4..8 are the 'ftyp' box type.
    const isMp4 =
      buffer.length >= 12 &&
      buffer.subarray(4, 8).toString('ascii') === 'ftyp';
    if (!isMp4) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr:
          'بند فيديو تجربة الإخلاء يقبل ملفات MP4 فقط؛ الملف المرفق ليس فيديو MP4 صالحاً.',
      });
    }
    return {
      fileFormat: CHECKLIST_FILE_FORMATS.MP4,
      extension: 'mp4',
      mimeType: 'video/mp4',
    };
  }

  const validated = await validateUploadedFileBuffer({
    buffer,
    originalFilename,
    allowedFormats: [
      ALLOWED_FILE_FORMATS.PDF,
      ALLOWED_FILE_FORMATS.DOCX,
      ALLOWED_FILE_FORMATS.XLSX,
    ],
    maxFileSizeMb: CHECKLIST_DOCUMENT_MAX_MB,
  });
  return {
    fileFormat: validated.fileFormat as ChecklistFileFormat,
    extension: validated.extension,
    mimeType: validated.mimeType,
  };
}


async function readFilePrefix(
  filePath: string,
  maxBytes: number,
): Promise<Buffer> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function validateChecklistFileFromPath(params: {
  slot: ChecklistSlotRaw;
  filePath: string;
  originalFilename: string;
}): Promise<{
  fileFormat: ChecklistFileFormat;
  extension: string;
  mimeType: string;
}> {
  const info = await fs.stat(params.filePath);
  const actualByteSize = info.size;
  if (params.slot.fileKind === 'video') {
    const prefix = await readFilePrefix(params.filePath, 64 * 1024);
    return validateChecklistFile({
      slot: params.slot,
      buffer: prefix,
      originalFilename: params.originalFilename,
      actualByteSize,
    });
  }
  const maxDocBytes = CHECKLIST_DOCUMENT_MAX_MB * 1024 * 1024;
  if (actualByteSize > maxDocBytes) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: `حجم الملف يتجاوز الحد الأقصى المسموح (${CHECKLIST_DOCUMENT_MAX_MB} ميجابايت).`,
    });
  }
  const buffer = await fs.readFile(params.filePath);
  return validateChecklistFile({
    slot: params.slot,
    buffer,
    originalFilename: params.originalFilename,
  });
}

function assertCanUploadToSlot(
  actor: AuthenticatedActor,
  slot: ChecklistSlotDocument,
): boolean {
  const isUniversityPlan = !slot.countedInPercentage;
  if (isUniversityPlan) {
    if (actor.role !== USER_ROLES.CENTER_ADMIN) {
      throw forbidden(
        'الخطة الاستراتيجية للجامعة يرفعها المركز مرة واحدة وتظهر لكل الكليات؛ الكلية لا ترفعها.',
      );
    }
  } else {
    if (actor.role === USER_ROLES.CENTER_ADMIN) {
      throw forbidden(
        'بنود ملف الكلية يرفعها مدير وحدة الجودة بالكلية؛ دور المركز هنا المراجعة والاعتماد.',
      );
    }
    if (actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR) {
      throw forbidden('رفع ملفات بنود الكلية متاح لمدير وحدة الجودة بالكلية فقط.');
    }
    if (!slot.facultyId || !actor.facultyObjectId?.equals(slot.facultyId)) {
      throw forbidden('تقدر ترفع في ملف كليتك بس، مش في ملفات الكليات التانية.');
    }
  }
  return isUniversityPlan;
}

/**
 * Shared pre-multer authorization guard for upload + direct-upload routes so
 * unauthorized users never get as far as parsing a 100 MB upload body.
 */
export async function authorizeChecklistSlotUpload(
  actor: AuthenticatedActor,
  slotId: string,
): Promise<void> {
  const slot = await loadSlotOr404(slotId);
  assertCanUploadToSlot(actor, slot);
  await assertFacultyActiveForSlotMutation(slot);
}

function parseExpectedVersionId(
  raw: string | null | undefined,
): Types.ObjectId | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (!mongoose.isValidObjectId(raw)) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'رقم إصدار البند المرسل غير صالح.',
    });
  }
  return new mongoose.Types.ObjectId(raw);
}

const DOCUMENT_FORMAT_BY_EXTENSION: Record<
  string,
  { fileFormat: ChecklistFileFormat; mimeType: string }
> = {
  pdf: { fileFormat: CHECKLIST_FILE_FORMATS.PDF, mimeType: 'application/pdf' },
  docx: {
    fileFormat: CHECKLIST_FILE_FORMATS.DOCX,
    mimeType:
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  xlsx: {
    fileFormat: CHECKLIST_FILE_FORMATS.XLSX,
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

/**
 * Declared-file check for a direct-upload intent. This only gates issuing a
 * signature; the real bytes are validated again on completion.
 */
function validateDeclaredChecklistFile(params: {
  slot: ChecklistSlotRaw;
  originalFilename: string;
  byteSize: number;
}): { extension: string; fileFormat: ChecklistFileFormat; mimeType: string } {
  const { slot, originalFilename, byteSize } = params;
  const extension =
    /\.([a-z0-9]+)$/i.exec(originalFilename.trim())?.[1]?.toLowerCase() ??
    '';

  if (slot.fileKind === 'video') {
    if (extension !== 'mp4') {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr:
          'بند فيديو تجربة الإخلاء يقبل ملفات MP4 فقط؛ الملف المختار ليس MP4.',
      });
    }
    if (byteSize > CHECKLIST_VIDEO_MAX_MB * 1024 * 1024) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr: `حجم الفيديو يتجاوز الحد الأقصى المسموح (${CHECKLIST_VIDEO_MAX_MB} ميجابايت).`,
      });
    }
    return {
      extension,
      fileFormat: CHECKLIST_FILE_FORMATS.MP4,
      mimeType: 'video/mp4',
    };
  }

  const format = DOCUMENT_FORMAT_BY_EXTENSION[extension];
  if (!format) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr:
        'بنود المستندات تقبل ملفات PDF أو DOCX أو XLSX فقط؛ صيغة الملف المختار غير مسموحة.',
    });
  }
  if (byteSize > CHECKLIST_DOCUMENT_MAX_MB * 1024 * 1024) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
      messageAr: `حجم الملف يتجاوز الحد الأقصى المسموح (${CHECKLIST_DOCUMENT_MAX_MB} ميجابايت).`,
    });
  }
  return { extension, ...format };
}

/** Shared tail of multipart + direct uploads: version row, status, audit, notify. */
async function finalizeChecklistUpload(params: {
  actor: AuthenticatedActor;
  slot: ChecklistSlotDocument;
  isUniversityPlan: boolean;
  originalFilename: string;
  noteAr?: string | null;
  req: Request;
  validated: {
    fileFormat: ChecklistFileFormat;
    mimeType: string;
  };
  byteSize: number;
  sha256Checksum: string;
  storageProviderName: 'LOCAL' | 'S3' | 'CLOUDINARY';
  storageKey: string;
  /** Cleanup if the version row cannot be created. */
  deleteStoredObject: () => Promise<void>;
}): Promise<ChecklistSlotDto> {
  const { actor, slot, req, isUniversityPlan } = params;
  const latest = await ChecklistFileVersionModel.findOne({ slotId: slot._id })
    .sort({ versionNumber: -1 })
    .select('versionNumber')
    .lean<{ versionNumber: number }>();
  const versionNumber = (latest?.versionNumber ?? 0) + 1;

  let version;
  try {
    version = await ChecklistFileVersionModel.create({
      slotId: slot._id,
      facultyId: slot.facultyId,
      versionNumber,
      originalFilename: normalizeUploadedFilename(params.originalFilename),
      fileFormat: params.validated.fileFormat,
      mimeType: params.validated.mimeType,
      byteSize: params.byteSize,
      sha256Checksum: params.sha256Checksum,
      storageProvider: params.storageProviderName,
      storageKey: params.storageKey,
      uploadNoteAr: params.noteAr ?? null,
      uploadedById: actor.objectId,
    });
  } catch (err) {
    await params.deleteStoredObject().catch(() => undefined);
    throw err;
  }

  const beforeStatus = slot.status;
  const uploadedAt = new Date();
  const slotUpdate: Record<string, unknown> = {
    currentVersionId: version._id,
    lastUploadedAt: uploadedAt,
    approvedVersionId: null,
  };
  if (!isUniversityPlan) {
    // Any (re-)upload — including replacing an approved file — goes back
    // to waiting for the centre's review, with no stale review state.
    slotUpdate.status = CHECKLIST_STATUSES.WAITING_REVIEW;
    slotUpdate.reviewNoteAr = null;
    slotUpdate.reviewNoteAt = null;
    slotUpdate.reviewNoteById = null;
  }
  const updatedSlot = await ChecklistSlotModel.findByIdAndUpdate(
    slot._id,
    { $set: slotUpdate },
    { returnDocument: 'after' },
  );
  if (!updatedSlot) {
    await params.deleteStoredObject().catch(() => undefined);
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'البند المطلوب غير موجود في ملف الكلية.',
    });
  }

  const faculty = updatedSlot.facultyId
    ? await FacultyModel.findById(updatedSlot.facultyId)
        .select('nameAr')
        .lean<{ nameAr: string }>()
    : null;
  const titleAr = slotDisplayTitle(updatedSlot.toObject());

  const uploadJobs: OutboxJobInput[] = [
    auditOutboxJob({
      actor: toAuditActor(actor),
      action: isUniversityPlan
        ? 'CHECKLIST_UNIVERSITY_PLAN_UPLOADED'
        : 'CHECKLIST_FILE_UPLOADED',
      summaryAr: isUniversityPlan
        ? `رفع المركز الخطة الاستراتيجية للجامعة (إصدار ${versionNumber}).`
        : `رفعت ${faculty?.nameAr ?? 'الكلية'} ملف «${titleAr}» (إصدار ${versionNumber}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: updatedSlot._id,
      facultyId: updatedSlot.facultyId,
      beforeState: { status: beforeStatus },
      afterState: { status: updatedSlot.status, versionNumber },
      req,
    }),
  ];
  if (!isUniversityPlan && updatedSlot.facultyId) {
    uploadJobs.push({
      kind: 'notify-checklist-uploaded',
      payload: {
        slotId: updatedSlot._id.toHexString(),
        facultyId: updatedSlot.facultyId.toHexString(),
        facultyNameAr: faculty?.nameAr ?? 'الكلية',
        itemTitleAr: titleAr,
        versionNumber,
      },
    });
  }
  await enqueueOutboxJobs(uploadJobs);

  const [dto] = await mapSlotsToDto([updatedSlot.toObject()]);
  return dto;
}

type StoredChecklistVersion = ChecklistFileVersionRaw & {
  storageKey: string;
};

function assertCanViewSlot(actor: AuthenticatedActor, slot: ChecklistSlotRaw): void {
  if (slot.facultyId) {
    assertCanViewFaculty(actor, slot.facultyId);
  } else if (
    actor.role !== USER_ROLES.CENTER_ADMIN &&
    actor.role !== USER_ROLES.REVIEWER &&
    actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR
  ) {
    throw forbidden('عرض الخطة الاستراتيجية للجامعة متاح للمركز والكليات.');
  }
}

async function resolveReadableSlot(
  actor: AuthenticatedActor,
  slotId: string,
): Promise<ChecklistSlotDocument> {
  const slot = await loadSlotOr404(slotId);
  assertCanViewSlot(actor, slot);
  return slot;
}

async function loadCurrentVersionOr404(
  slot: ChecklistSlotDocument,
): Promise<StoredChecklistVersion> {
  if (!slot.currentVersionId) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'البند ده لسه ما اترفعلوش ملف.',
    });
  }
  const version = await ChecklistFileVersionModel.findById(
    slot.currentVersionId,
  )
    .select('+storageKey')
    .lean<StoredChecklistVersion>();
  if (!version) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'ملف البند غير موجود.',
    });
  }
  return version;
}

async function loadVersionByNumberOr404(
  slot: ChecklistSlotDocument,
  versionNumber: number,
): Promise<StoredChecklistVersion> {
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'رقم إصدار الملف غير صالح.',
    });
  }
  const version = await ChecklistFileVersionModel.findOne({
    slotId: slot._id,
    versionNumber,
  })
    .select('+storageKey')
    .lean<StoredChecklistVersion>();
  if (!version) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'إصدار الملف المطلوب غير موجود.',
    });
  }
  return version;
}

async function signedFileUrlForVersion(
  version: StoredChecklistVersion,
): Promise<ChecklistFileUrlDto> {
  const storage = getStorageProviderByName(version.storageProvider);
  if (!storage.createSignedDownloadUrl) {
    return { url: null, expiresAt: null };
  }
  const signed = await storage.createSignedDownloadUrl(version.storageKey);
  return signed
    ? { url: signed.url, expiresAt: signed.expiresAt.toISOString() }
    : { url: null, expiresAt: null };
}

async function respondWithVersionFile(
  version: StoredChecklistVersion,
  res: Response,
): Promise<void> {
  const storage = getStorageProviderByName(version.storageProvider);
  if (storage.createSignedDownloadUrl) {
    const signed = await storage.createSignedDownloadUrl(version.storageKey);
    if (signed) {
      res.redirect(302, signed.url);
      return;
    }
  }
  if (!(await storage.exists(version.storageKey))) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr:
        'ملف البند غير متاح حاليًا على وحدة التخزين؛ لو النشر لسه من غير Cloudinary فالملفات المؤقتة ممكن تضيع مع إعادة النشر.',
    });
  }

  const ext = version.fileFormat.toLowerCase();
  const asciiFallback =
    version.originalFilename
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\;]/g, '_') || `checklist-file.${ext}`;

  res.setHeader('Content-Type', version.mimeType);
  res.setHeader('Content-Length', String(version.byteSize));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(version.originalFilename)}`,
  );

  const stream = storage.openReadStream(version.storageKey);
  stream.on('error', (streamErr) => {
    if (!res.headersSent) {
      res.status(500).end();
    } else {
      res.destroy(streamErr);
    }
  });
  stream.pipe(res);
}

/** Persist the centre decision against the exact version it judged. */
async function recordVersionReview(params: {
  slotId: Types.ObjectId;
  versionId: Types.ObjectId | null;
  outcome: ChecklistVersionOutcome;
  noteAr: string | null;
  actor: AuthenticatedActor;
}): Promise<void> {
  if (!params.versionId) return;
  try {
    const version = await ChecklistFileVersionModel.findById(params.versionId)
      .select('versionNumber')
      .lean<{ versionNumber: number }>();
    if (!version) return;
    await ChecklistVersionReviewModel.create({
      slotId: params.slotId,
      versionId: params.versionId,
      versionNumber: version.versionNumber,
      outcome: params.outcome,
      noteAr: params.noteAr,
      reviewedById: params.actor.objectId,
    });
  } catch (err) {
    // History enrichment must never fail the review action itself; the
    // slot state (status + live note) still carries the decision.
    logger.error('checklist version review record failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export function formatDeadlineDateAr(
  deadlineAt: string | Date,
): string {
  const date = deadlineAt instanceof Date ? deadlineAt : new Date(deadlineAt);
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

function canEditChecklistItems(actor: AuthenticatedActor): boolean {
  return (
    actor.role === USER_ROLES.CENTER_ADMIN ||
    actor.role === USER_ROLES.SYSTEM_ADMIN
  );
}

function assertCanEditChecklistItems(actor: AuthenticatedActor): void {
  if (!canEditChecklistItems(actor)) {
    throw forbidden(
      'تعديل بنود ملف الكلية (إضافة أو حذف أو إعادة تسمية) من صلاحيات المركز فقط.',
    );
  }
}

export class ChecklistService {
  static async getHome(actor: AuthenticatedActor): Promise<ChecklistHomeDto> {
    if (
      actor.role !== USER_ROLES.CENTER_ADMIN &&
      actor.role !== USER_ROLES.REVIEWER
    ) {
      throw forbidden(
        'صفحة كل الكليات متاحة للمركز؛ مدير الكلية يدخل على ملف كليته مباشرة.',
      );
    }
    await ensureChecklistBootstrap();
    // No cron: the centre home read sweeps due deadline reminders.
    await sweepChecklistDeadlineReminders({ facultyId: null });

    const faculties = await FacultyModel.find({ isActive: true })
      .sort({ nameAr: 1 })
      .lean<Array<FacultyRaw & { _id: Types.ObjectId }>>();
    const slots = await ChecklistSlotModel.find({
      facultyId: { $in: faculties.map((f) => f._id) },
      isActive: true,
      countedInPercentage: true,
    })
      .select('facultyId status countedInPercentage')
      .lean<ChecklistSlotRaw[]>();

    const cards = faculties.map((faculty) => ({
      facultyId: faculty._id.toHexString(),
      facultyNameAr: faculty.nameAr,
      counts: computeChecklistCounts(
        slots.filter((s) => s.facultyId?.equals(faculty._id)),
      ),
    }));
    // Highest completion first, like the approved concept.
    cards.sort((a, b) => b.counts.percentage - a.counts.percentage);

    return { university: computeChecklistCounts(slots), faculties: cards };
  }

  static async getFacultyPage(
    actor: AuthenticatedActor,
    facultyId: string,
  ): Promise<ChecklistFacultyPageDto> {
    const faculty = await loadFacultyOr404(facultyId);
    assertCanViewFaculty(actor, faculty._id);
    await ensureChecklistBootstrap();
    await sweepChecklistDeadlineReminders({ facultyId: faculty._id });

    const [planSlot, facultySlots] = await Promise.all([
      ChecklistSlotModel.findOne({
        facultyId: null,
        itemKey: CHECKLIST_ITEM_KEYS.UNIVERSITY_STRATEGIC_PLAN,
      }).lean<ChecklistSlotRaw>(),
      ChecklistSlotModel.find({ facultyId: faculty._id, isActive: true })
        .sort({ sortOrder: 1 })
        .lean<ChecklistSlotRaw[]>(),
    ]);

    const ordered = [...(planSlot ? [planSlot] : []), ...facultySlots];
    const canEditItems = canEditChecklistItems(actor);
    return {
      facultyId: faculty._id.toHexString(),
      facultyNameAr: faculty.nameAr,
      counts: computeChecklistCounts(facultySlots),
      slots: await mapSlotsToDto(ordered),
      items: canEditItems
        ? await ChecklistService.listItemsForFaculty(faculty._id)
        : [],
      permissions: {
        canUpload:
          actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
          Boolean(actor.facultyObjectId?.equals(faculty._id)),
        canReview: actor.role === USER_ROLES.CENTER_ADMIN,
        canUploadUniversityPlan: actor.role === USER_ROLES.CENTER_ADMIN,
        canEditItems,
      },
    };
  }

  static async uploadToSlot(params: {
    actor: AuthenticatedActor;
    slotId: string;
    file: { path?: string; buffer?: Buffer; originalname: string };
    noteAr?: string | null;
    req: Request;
  }): Promise<ChecklistSlotDto> {
    const { actor, file, req } = params;
    const slot = await loadSlotOr404(params.slotId);
    const isUniversityPlan = assertCanUploadToSlot(actor, slot);
    await assertFacultyActiveForSlotMutation(slot);

    let validated: {
      fileFormat: ChecklistFileFormat;
      extension: string;
      mimeType: string;
    };
    let put: { byteSize: number; sha256Checksum: string; storageKey?: string };
    let logicalKey: string;
    const storage = getStorageProvider();
    const latest = await ChecklistFileVersionModel.findOne({ slotId: slot._id })
      .sort({ versionNumber: -1 })
      .select('versionNumber')
      .lean<{ versionNumber: number }>();
    const versionNumber = (latest?.versionNumber ?? 0) + 1;

    if (file.path) {
      validated = await validateChecklistFileFromPath({
        slot: slot.toObject(),
        filePath: file.path,
        originalFilename: file.originalname,
      });
      logicalKey = `checklist/${slot._id.toHexString()}/v${versionNumber}-${randomUUID()}.${validated.extension}`;
      put = await storage.putStream(logicalKey, createReadStream(file.path));
    } else {
      const buffer = file.buffer ?? Buffer.alloc(0);
      validated = await validateChecklistFile({
        slot: slot.toObject(),
        buffer,
        originalFilename: file.originalname,
      });
      logicalKey = `checklist/${slot._id.toHexString()}/v${versionNumber}-${randomUUID()}.${validated.extension}`;
      put = await storage.putBuffer(logicalKey, buffer);
    }
    const storageKey = put.storageKey ?? logicalKey;

    return finalizeChecklistUpload({
      actor,
      slot,
      isUniversityPlan,
      originalFilename: file.originalname,
      noteAr: params.noteAr ?? null,
      req,
      validated,
      byteSize: put.byteSize,
      sha256Checksum: put.sha256Checksum,
      storageProviderName: storage.providerName,
      storageKey,
      deleteStoredObject: () => storage.deleteObject(storageKey),
    });
  }

  /**
   * Step 1 of the Vercel-safe upload: authorize + sign a one-slot,
   * one-destination Cloudinary upload. The browser then sends the bytes
   * straight to Cloudinary, bypassing the function's ~4.5 MB body cap.
   * Returns 501 on the local driver so the client falls back to multipart.
   */
  static async createDirectUploadIntent(params: {
    actor: AuthenticatedActor;
    slotId: string;
    input: ChecklistDirectUploadIntentInput;
  }): Promise<ChecklistDirectUploadIntentDto> {
    const slot = await loadSlotOr404(params.slotId);
    assertCanUploadToSlot(params.actor, slot);
    await assertFacultyActiveForSlotMutation(slot);
    const declared = validateDeclaredChecklistFile({
      slot: slot.toObject(),
      originalFilename: params.input.originalFilename,
      byteSize: params.input.byteSize,
    });

    const storage = getStorageProvider();
    if (!storage.createSignedDirectUpload) {
      const cloudinaryPending =
        Boolean(process.env.VERCEL) ||
        process.env.STORAGE_DRIVER === 'cloudinary';
      throw new AppError({
        statusCode: 501,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: cloudinaryPending
          ? 'Cloudinary لسه مش مضبوط على السيرفر: الملفات الصغيرة هتترفع مؤقتًا وممكن تضيع مع إعادة النشر، والملفات الأكبر من 4.5 ميجابايت مش هتترفع لحد ما مفاتيح Cloudinary تتضاف.'
          : 'الرفع المباشر غير مفعّل على وحدة التخزين الحالية؛ هيتم الرفع بالطريقة العادية.',
      });
    }
    const logicalKey = `checklist/${slot._id.toHexString()}/direct-${randomUUID()}.${declared.extension}`;
    const signed = await storage.createSignedDirectUpload(logicalKey);
    return {
      uploadUrl: signed.uploadUrl,
      storageKey: signed.storageKey,
      fields: signed.fields,
      expiresAt: signed.expiresAt.toISOString(),
    };
  }

  /**
   * Step 2: the asset is already on Cloudinary. Re-authorize, verify it via
   * the Admin API, stream it back once to validate the real bytes (magic
   * bytes + size) and compute SHA-256, then register the version. A failed
   * validation deletes the orphan asset instead of registering it.
   */
  static async completeDirectUpload(params: {
    actor: AuthenticatedActor;
    slotId: string;
    input: ChecklistDirectUploadCompleteInput;
    req: Request;
  }): Promise<ChecklistSlotDto> {
    const { actor, input, req } = params;
    const slot = await loadSlotOr404(params.slotId);
    const isUniversityPlan = assertCanUploadToSlot(actor, slot);
    await assertFacultyActiveForSlotMutation(slot);
    const declared = validateDeclaredChecklistFile({
      slot: slot.toObject(),
      originalFilename: input.originalFilename,
      byteSize: input.byteSize,
    });

    const storage = getStorageProvider();
    if (!storage.verifyDirectUpload) {
      throw new AppError({
        statusCode: 501,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: 'الرفع المباشر غير مفعّل على وحدة التخزين الحالية.',
      });
    }

    const expectedSegment = `/checklist/${slot._id.toHexString()}/direct-`;
    if (
      !input.storageKey.includes(expectedSegment) ||
      !input.storageKey.toLowerCase().endsWith(`.${declared.extension}`)
    ) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr: 'بيانات إتمام الرفع لا تخص هذا البند؛ أعد الرفع من صفحة الكلية.',
      });
    }

    const alreadyRegistered = await ChecklistFileVersionModel.exists({
      storageKey: input.storageKey,
    });
    if (alreadyRegistered) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'الملف ده اتسجل قبل كده على البند؛ حدّث الصفحة عشان تشوفه.',
      });
    }

    const asset = await storage.verifyDirectUpload(input.storageKey);
    const deleteAsset = () =>
      storage.deleteObject(asset.storageKey).catch(() => undefined);

    if (
      asset.byteSize !== input.byteSize ||
      asset.format !== declared.extension ||
      asset.resourceType !== (slot.fileKind === 'video' ? 'video' : 'raw')
    ) {
      await deleteAsset();
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr:
          'الملف اللي وصل Cloudinary مختلف عن الملف المعلن (الحجم أو الصيغة)؛ أعد الرفع.',
      });
    }

    // Stream the stored bytes once: hash everything, keep documents whole
    // for OOXML validation, keep only a prefix of videos.
    const hash = createHash('sha256');
    const keptChunks: Buffer[] = [];
    let keptBytes = 0;
    let streamedBytes = 0;
    const keepLimit =
      slot.fileKind === 'video' ? 64 * 1024 : Number.MAX_SAFE_INTEGER;
    try {
      for await (const chunk of storage.openReadStream(asset.storageKey)) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        streamedBytes += buf.byteLength;
        hash.update(buf);
        if (keptBytes < keepLimit) {
          const slice = buf.subarray(0, keepLimit - keptBytes);
          keptChunks.push(slice);
          keptBytes += slice.byteLength;
        }
      }
    } catch {
      await deleteAsset();
      throw new AppError({
        statusCode: 502,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr:
          'تعذر التحقق من الملف على Cloudinary بعد الرفع؛ لو الملف PDF تأكد من تفعيل Allow delivery of PDF and ZIP في إعدادات Cloudinary ثم أعد الرفع.',
      });
    }

    if (streamedBytes !== asset.byteSize) {
      await deleteAsset();
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr: 'حجم الملف على Cloudinary غير مكتمل؛ أعد الرفع مرة أخرى.',
      });
    }

    let validated;
    try {
      validated = await validateChecklistFile({
        slot: slot.toObject(),
        buffer: Buffer.concat(keptChunks),
        originalFilename: input.originalFilename,
        actualByteSize: streamedBytes,
      });
    } catch (err) {
      await deleteAsset();
      throw err;
    }
    if (validated.extension !== declared.extension) {
      await deleteAsset();
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr:
          'صيغة الملف الفعلية مختلفة عن امتداده؛ أعد رفع ملف بالصيغة الصحيحة.',
      });
    }

    return finalizeChecklistUpload({
      actor,
      slot,
      isUniversityPlan,
      originalFilename: input.originalFilename,
      noteAr: input.noteAr ?? null,
      req,
      validated,
      byteSize: streamedBytes,
      sha256Checksum: hash.digest('hex'),
      storageProviderName: storage.providerName,
      storageKey: asset.storageKey,
      deleteStoredObject: () => storage.deleteObject(asset.storageKey),
    });
  }

  static async approveSlot(params: {
    actor: AuthenticatedActor;
    slotId: string;
    expectedVersionId?: string | null;
    req: Request;
  }): Promise<ChecklistSlotDto> {
    const { actor, req } = params;
    if (actor.role !== USER_ROLES.CENTER_ADMIN) {
      throw forbidden('اعتماد بنود ملف الكلية من صلاحيات المركز فقط.');
    }
    const slot = await loadSlotOr404(params.slotId);
    if (!slot.countedInPercentage) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.INVALID_STATE_TRANSITION,
        messageAr: 'الخطة الاستراتيجية للجامعة لا تدخل في الاعتماد أو النسبة.',
      });
    }
    if (slot.status !== CHECKLIST_STATUSES.WAITING_REVIEW) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.INVALID_STATE_TRANSITION,
        messageAr:
          slot.status === CHECKLIST_STATUSES.APPROVED
            ? 'البند ده معتمد بالفعل.'
            : slot.status === CHECKLIST_STATUSES.MISSING
              ? 'البند ده لسه ما اترفعش، فلا يمكن اعتماده.'
              : 'البند ده محتاج تعديل من الكلية الأول قبل الاعتماد.',
      });
    }
    await assertFacultyActiveForSlotMutation(slot);

    const expectedVersionId = parseExpectedVersionId(params.expectedVersionId);
    const targetVersionId = expectedVersionId ?? slot.currentVersionId ?? null;
    const updated = await ChecklistSlotModel.findOneAndUpdate(
      {
        _id: slot._id,
        isActive: true,
        status: CHECKLIST_STATUSES.WAITING_REVIEW,
        currentVersionId: targetVersionId,
      },
      {
        $set: {
          status: CHECKLIST_STATUSES.APPROVED,
          approvedVersionId: targetVersionId,
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr:
          'تم تغيير البند أو رفع نسخة أحدث أثناء المراجعة؛ حدّث الصفحة وحاول مرة أخرى.',
      });
    }
    const titleAr = slotDisplayTitle(updated.toObject());
    await recordVersionReview({
      slotId: updated._id,
      versionId: targetVersionId,
      outcome: CHECKLIST_VERSION_OUTCOMES.APPROVED,
      noteAr: null,
      actor,
    });

    const approveJobs: OutboxJobInput[] = [
      auditOutboxJob({
        actor: toAuditActor(actor),
        action: 'CHECKLIST_SLOT_APPROVED',
        summaryAr: `اعتمد المركز بند «${titleAr}».`,
        entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
        entityId: updated._id,
        facultyId: updated.facultyId,
        beforeState: { status: CHECKLIST_STATUSES.WAITING_REVIEW },
        afterState: { status: updated.status },
        req,
      }),
    ];
    if (updated.facultyId) {
      approveJobs.push({
        kind: 'notify-checklist-approved',
        payload: {
          slotId: updated._id.toHexString(),
          facultyId: updated.facultyId.toHexString(),
          itemTitleAr: titleAr,
        },
      });
    }
    await enqueueOutboxJobs(approveJobs);

    const [dto] = await mapSlotsToDto([updated.toObject()]);
    return dto;
  }

  static async requestModification(params: {
    actor: AuthenticatedActor;
    slotId: string;
    noteAr: string;
    expectedVersionId?: string | null;
    req: Request;
  }): Promise<ChecklistSlotDto> {
    const { actor, req } = params;
    if (actor.role !== USER_ROLES.CENTER_ADMIN) {
      throw forbidden('طلب تعديل بنود ملف الكلية من صلاحيات المركز فقط.');
    }
    const slot = await loadSlotOr404(params.slotId);
    if (!slot.countedInPercentage) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.INVALID_STATE_TRANSITION,
        messageAr: 'الخطة الاستراتيجية للجامعة يرفعها المركز نفسه، فلا يُطلب تعديلها من كلية.',
      });
    }
    if (slot.status !== CHECKLIST_STATUSES.WAITING_REVIEW) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.INVALID_STATE_TRANSITION,
        messageAr:
          slot.status === CHECKLIST_STATUSES.MISSING
            ? 'البند ده لسه ما اترفعش، فلا يمكن طلب تعديله.'
            : slot.status === CHECKLIST_STATUSES.APPROVED
              ? 'البند ده معتمد بالفعل؛ طلب التعديل يكون على بند مستني المراجعة.'
              : 'البند ده مطلوب تعديله بالفعل ومستني الكلية ترفع نسخة جديدة.',
      });
    }
    await assertFacultyActiveForSlotMutation(slot);

    const expectedVersionId = parseExpectedVersionId(params.expectedVersionId);
    const targetVersionId = expectedVersionId ?? slot.currentVersionId ?? null;
    const updated = await ChecklistSlotModel.findOneAndUpdate(
      {
        _id: slot._id,
        isActive: true,
        status: CHECKLIST_STATUSES.WAITING_REVIEW,
        currentVersionId: targetVersionId,
      },
      {
        $set: {
          status: CHECKLIST_STATUSES.NEEDS_MODIFICATION,
          reviewNoteAr: params.noteAr,
          reviewNoteAt: new Date(),
          reviewNoteById: actor.objectId,
          approvedVersionId: null,
        },
      },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr:
          'تم تغيير البند أو رفع نسخة أحدث أثناء المراجعة؛ حدّث الصفحة وحاول مرة أخرى.',
      });
    }
    const titleAr = slotDisplayTitle(updated.toObject());
    await recordVersionReview({
      slotId: updated._id,
      versionId: targetVersionId,
      outcome: CHECKLIST_VERSION_OUTCOMES.MODIFICATION_REQUESTED,
      noteAr: params.noteAr,
      actor,
    });

    const modificationJobs: OutboxJobInput[] = [
      auditOutboxJob({
        actor: toAuditActor(actor),
        action: 'CHECKLIST_MODIFICATION_REQUESTED',
        summaryAr: `طلب المركز تعديل بند «${titleAr}»: ${params.noteAr}`,
        entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
        entityId: updated._id,
        facultyId: updated.facultyId,
        beforeState: { status: CHECKLIST_STATUSES.WAITING_REVIEW },
        afterState: { status: updated.status, reviewNoteAr: params.noteAr },
        req,
      }),
    ];
    if (updated.facultyId) {
      modificationJobs.push({
        kind: 'notify-checklist-modification',
        payload: {
          slotId: updated._id.toHexString(),
          facultyId: updated.facultyId.toHexString(),
          itemTitleAr: titleAr,
          noteAr: params.noteAr,
        },
      });
    }
    await enqueueOutboxJobs(modificationJobs);

    const [dto] = await mapSlotsToDto([updated.toObject()]);
    return dto;
  }

  static async listVersions(
    actor: AuthenticatedActor,
    slotId: string,
  ): Promise<ChecklistVersionDto[]> {
    const slot = await resolveReadableSlot(actor, slotId);

    const [versions, reviews] = await Promise.all([
      ChecklistFileVersionModel.find({ slotId: slot._id })
        .sort({ versionNumber: -1 })
        .select(
          'versionNumber originalFilename fileFormat byteSize createdAt uploadNoteAr uploadedById',
        )
        .populate('uploadedById', 'fullNameAr')
        .lean<VersionWithUploader[]>(),
      ChecklistVersionReviewModel.find({ slotId: slot._id })
        .sort({ createdAt: -1 })
        .populate('reviewedById', 'fullNameAr')
        .lean<
          Array<{
            versionId: Types.ObjectId;
            outcome: ChecklistVersionOutcome;
            noteAr: string | null;
            createdAt: Date;
            reviewedById: Types.ObjectId | UploaderSummary | null;
          }>
        >(),
    ]);
    // Latest decision per version wins.
    const reviewByVersionId = new Map<string, (typeof reviews)[number]>();
    for (const review of reviews) {
      const key = review.versionId.toHexString();
      if (!reviewByVersionId.has(key)) reviewByVersionId.set(key, review);
    }
    const liveReviewerName = slot.reviewNoteById
      ? populatedUploaderName(
          await UserModel.findById(slot.reviewNoteById)
            .select('fullNameAr')
            .lean<UploaderSummary | null>(),
        )
      : null;

    return versions.map((v) => {
      const isCurrent = Boolean(slot.currentVersionId?.equals(v._id));
      const review = reviewByVersionId.get(v._id.toHexString());
      let outcome: ChecklistVersionOutcome;
      let reviewNoteAr: string | null = null;
      let reviewedAt: string | null = null;
      let reviewedByNameAr: string | null = null;
      if (review) {
        outcome = review.outcome;
        reviewNoteAr = review.noteAr ?? null;
        reviewedAt = review.createdAt.toISOString();
        reviewedByNameAr = populatedUploaderName(review.reviewedById);
      } else if (
        slot.approvedVersionId?.equals(v._id) ||
        (isCurrent && slot.status === CHECKLIST_STATUSES.APPROVED)
      ) {
        // Pre-history approvals: derive from the slot's approved marker.
        outcome = CHECKLIST_VERSION_OUTCOMES.APPROVED;
      } else if (
        isCurrent &&
        slot.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION
      ) {
        outcome = CHECKLIST_VERSION_OUTCOMES.MODIFICATION_REQUESTED;
        reviewNoteAr = slot.reviewNoteAr ?? null;
        reviewedAt = slot.reviewNoteAt
          ? slot.reviewNoteAt.toISOString()
          : null;
        reviewedByNameAr = liveReviewerName;
      } else if (isCurrent) {
        outcome = CHECKLIST_VERSION_OUTCOMES.WAITING_REVIEW;
      } else {
        outcome = CHECKLIST_VERSION_OUTCOMES.SUPERSEDED;
      }
      return {
        id: v._id.toHexString(),
        versionNumber: v.versionNumber,
        originalFilename: v.originalFilename,
        fileFormat: v.fileFormat as ChecklistFileFormat,
        byteSize: v.byteSize,
        uploadedAt: v.createdAt.toISOString(),
        uploadedByNameAr: populatedUploaderName(v.uploadedById),
        uploadNoteAr: v.uploadNoteAr ?? null,
        isCurrent,
        outcome,
        reviewNoteAr,
        reviewedAt,
        reviewedByNameAr,
      };
    });
  }

  /**
   * Short-lived signed Cloudinary URL for viewing the current file without
   * proxying bytes through the API function. Local storage returns null and
   * the client falls back to the authenticated blob download.
   */
  static async getFileUrl(params: {
    actor: AuthenticatedActor;
    slotId: string;
  }): Promise<ChecklistFileUrlDto> {
    const slot = await resolveReadableSlot(params.actor, params.slotId);
    const version = await loadCurrentVersionOr404(slot);
    return signedFileUrlForVersion(version);
  }

  static async getVersionFileUrl(params: {
    actor: AuthenticatedActor;
    slotId: string;
    versionNumber: number;
  }): Promise<ChecklistFileUrlDto> {
    const slot = await resolveReadableSlot(params.actor, params.slotId);
    const version = await loadVersionByNumberOr404(
      slot,
      params.versionNumber,
    );
    return signedFileUrlForVersion(version);
  }

  static async downloadCurrentFile(params: {
    actor: AuthenticatedActor;
    slotId: string;
    res: Response;
  }): Promise<void> {
    const slot = await resolveReadableSlot(params.actor, params.slotId);
    const version = await loadCurrentVersionOr404(slot);
    await respondWithVersionFile(version, params.res);
  }

  static async downloadVersionFile(params: {
    actor: AuthenticatedActor;
    slotId: string;
    versionNumber: number;
    res: Response;
  }): Promise<void> {
    const slot = await resolveReadableSlot(params.actor, params.slotId);
    const version = await loadVersionByNumberOr404(
      slot,
      params.versionNumber,
    );
    await respondWithVersionFile(version, params.res);
  }

  // ---- Centre edits checklist items (core round 2026-12-19) ----

  static async listItemsForFaculty(
    facultyId: Types.ObjectId,
  ): Promise<ChecklistItemDto[]> {
    const items = await ensureChecklistItemDefinitions(facultyId);
    const slots = await ChecklistSlotModel.find({
      facultyId,
      countedInPercentage: true,
    })
      .select('itemKey status currentVersionId isActive')
      .lean<ChecklistSlotRaw[]>();
    return items.map((item) => {
      const own = slots.filter((slot) => slot.itemKey === item.itemKey);
      const relevant = item.isActive
        ? own.filter((slot) => slot.isActive)
        : own;
      return {
        id: item._id.toHexString(),
        facultyId: facultyId.toHexString(),
        itemKey: item.itemKey,
        titleAr: item.titleAr,
        itemType: item.itemType as ChecklistItemType,
        years: [...item.years],
        fileKind: item.fileKind as 'document' | 'video',
        groupNumber: item.groupNumber,
        deadlineAt: item.deadlineAt
          ? new Date(item.deadlineAt).toISOString()
          : null,
        isActive: item.isActive,
        isTemplate: item.isTemplate,
        slotCount: relevant.length,
        approvedSlotCount: relevant.filter(
          (slot) => slot.status === CHECKLIST_STATUSES.APPROVED,
        ).length,
        filedSlotCount: relevant.filter((slot) => slot.currentVersionId)
          .length,
      };
    });
  }

  private static normalizeItemTitle(titleAr: string): string {
    return titleAr.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar-EG');
  }

  private static async targetFaculties(
    scope: ChecklistItemScope,
    facultyId: Types.ObjectId,
  ): Promise<Array<FacultyRaw & { _id: Types.ObjectId }>> {
    if (scope !== 'all') {
      const faculty = await FacultyModel.findById(facultyId).lean<
        FacultyRaw & { _id: Types.ObjectId }
      >();
      return faculty ? [faculty] : [];
    }
    return FacultyModel.find({ isActive: true })
      .sort({ nameAr: 1 })
      .lean<Array<FacultyRaw & { _id: Types.ObjectId }>>();
  }

  private static itemEditJobs(params: {
    actor: AuthenticatedActor;
    req: Request;
    action: string;
    summaryAr: string;
    itemId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
    changeAr: string;
    scope: ChecklistItemScope;
    beforeState: Record<string, unknown> | null;
    afterState: Record<string, unknown> | null;
    /** Deadline edits notify with their own type/title. */
    notifyKind?:
      | 'notify-checklist-items-changed'
      | 'notify-checklist-deadline-changed';
  }): OutboxJobInput[] {
    return [
      auditOutboxJob({
        actor: toAuditActor(params.actor),
        action: params.action,
        summaryAr: params.summaryAr,
        entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_ITEM,
        entityId: params.itemId,
        facultyId: params.facultyId,
        beforeState: params.beforeState,
        afterState: { ...params.afterState, scope: params.scope },
        req: params.req,
      }),
      {
        kind: params.notifyKind ?? 'notify-checklist-items-changed',
        payload: {
          itemId: params.itemId.toHexString(),
          facultyId: params.facultyId.toHexString(),
          itemTitleAr: params.itemTitleAr,
          changeAr: params.changeAr,
        },
      },
    ];
  }

  static async addItem(params: {
    actor: AuthenticatedActor;
    facultyId: string;
    input: AddChecklistItemInput;
    req: Request;
  }): Promise<ChecklistItemEditResultDto> {
    assertCanEditChecklistItems(params.actor);
    const homeFaculty = await loadFacultyOr404(params.facultyId);
    const { input } = params;
    const titleAr = input.titleAr.trim().replace(/\s+/g, ' ');
    const years =
      input.itemType === CHECKLIST_ITEM_TYPES.YEARLY
        ? [...new Set((input.years ?? defaultChecklistYears()).map((y) => y.trim()))]
        : [];
    if (input.itemType === CHECKLIST_ITEM_TYPES.YEARLY && years.length === 0) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'لازم سنة واحدة على الأقل للبند السنوي.',
      });
    }
    // One shared key across faculties so later all-faculties edits match.
    const itemKey = `custom-${randomUUID().slice(0, 12)}`;
    const faculties = await ChecklistService.targetFaculties(
      input.scope,
      homeFaculty._id,
    );
    const results: ChecklistItemEditResultDto['results'] = [];
    const jobs: OutboxJobInput[] = [];

    for (const faculty of faculties) {
      const items = await ensureChecklistItemDefinitions(faculty._id);
      const duplicate = items.find(
        (item) =>
          ChecklistService.normalizeItemTitle(item.titleAr) ===
          ChecklistService.normalizeItemTitle(titleAr),
      );
      if (duplicate) {
        results.push({
          facultyId: faculty._id.toHexString(),
          facultyNameAr: faculty.nameAr,
          status: 'skipped',
          messageAr: duplicate.isActive
            ? 'البند موجود بالفعل عند الكلية دي، فما اتضافش تاني.'
            : 'البند موجود لكن محذوف عند الكلية دي؛ استرجعه بدل ما تضيفه من جديد عشان ملفاته القديمة ترجع معاه.',
          slotCount: 0,
        });
        continue;
      }
      const groupNumber =
        items.reduce((max, item) => Math.max(max, item.groupNumber), 13) + 1;
      const created = await ChecklistItemModel.create({
        facultyId: faculty._id,
        itemKey,
        titleAr,
        itemType: input.itemType,
        years,
        deadlineAt: input.deadlineAt
          ? checklistDeadlineToDate(input.deadlineAt)
          : null,
        fileKind: 'document',
        groupNumber,
        sortOrder: groupNumber * 100,
        isActive: true,
        isTemplate: false,
      });
      await ensureChecklistSlotsForFaculty(faculty._id);
      const slotCount = await ChecklistSlotModel.countDocuments({
        facultyId: faculty._id,
        itemKey,
        isActive: true,
      });
      results.push({
        facultyId: faculty._id.toHexString(),
        facultyNameAr: faculty.nameAr,
        status: 'done',
        messageAr:
          slotCount === 0
            ? 'اتضاف البند؛ لسه ما عندوش خانات لأن الكلية ما عندهاش برامج نشطة، وأول ما يتضاف برنامج هتظهر خانته.'
            : `اتضاف البند بـ${slotCount} خانة جديدة في النسبة.`,
        slotCount,
      });
      jobs.push(
        ...ChecklistService.itemEditJobs({
          actor: params.actor,
          req: params.req,
          action: 'CHECKLIST_ITEM_ADDED',
          summaryAr: `أضاف المركز بند «${titleAr}» لملف ${faculty.nameAr}${input.scope === 'all' ? ' (ضمن إضافة لكل الكليات)' : ''}.`,
          itemId: created._id,
          facultyId: faculty._id,
          itemTitleAr: titleAr,
          changeAr: input.deadlineAt
            ? `اتضاف بند جديد لملف كليتكم بموعد نهائي ${formatDeadlineDateAr(input.deadlineAt)}`
            : 'اتضاف بند جديد لملف كليتكم',
          scope: input.scope,
          beforeState: null,
          afterState: {
            titleAr,
            itemType: input.itemType,
            years,
            slotCount,
            deadlineAt: input.deadlineAt ?? null,
          },
        }),
      );
    }
    await enqueueOutboxJobs(jobs);
    return { action: 'added', scope: input.scope, titleAr, results };
  }

  private static async loadItemOr404(
    itemId: string,
  ): Promise<ChecklistItemDocument> {
    if (!mongoose.isValidObjectId(itemId)) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'البند المطلوب غير موجود.',
      });
    }
    const item = await ChecklistItemModel.findById(itemId);
    if (!item) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'البند المطلوب غير موجود.',
      });
    }
    return item;
  }

  private static async matchingItems(
    source: ChecklistItemDocument,
    scope: ChecklistItemScope,
  ): Promise<{
    items: ChecklistItemDocument[];
    facultyById: Map<string, FacultyRaw & { _id: Types.ObjectId }>;
  }> {
    const faculties = await ChecklistService.targetFaculties(
      scope,
      source.facultyId,
    );
    const facultyById = new Map(
      faculties.map((f) => [f._id.toHexString(), f]),
    );
    // Make sure every target faculty has definitions before matching, so
    // an all-faculties edit reaches faculties never opened since upgrade.
    for (const faculty of faculties) {
      await ensureChecklistItemDefinitions(faculty._id);
    }
    const items = await ChecklistItemModel.find({
      itemKey: source.itemKey,
      facultyId: { $in: faculties.map((f) => f._id) },
    }).sort({ sortOrder: 1 });
    return { items, facultyById };
  }

  static async renameItem(params: {
    actor: AuthenticatedActor;
    itemId: string;
    titleAr: string;
    scope: ChecklistItemScope;
    req: Request;
  }): Promise<ChecklistItemEditResultDto> {
    assertCanEditChecklistItems(params.actor);
    const source = await ChecklistService.loadItemOr404(params.itemId);
    const titleAr = params.titleAr.trim().replace(/\s+/g, ' ');
    const { items, facultyById } = await ChecklistService.matchingItems(
      source,
      params.scope,
    );
    const results: ChecklistItemEditResultDto['results'] = [];
    const jobs: OutboxJobInput[] = [];

    for (const item of items) {
      const faculty = facultyById.get(item.facultyId.toHexString());
      const facultyNameAr = faculty?.nameAr ?? 'الكلية';
      if (item.titleAr === titleAr) {
        results.push({
          facultyId: item.facultyId.toHexString(),
          facultyNameAr,
          status: 'skipped',
          messageAr: 'الاسم هو نفسه الحالي، فما اتغيرش حاجة.',
          slotCount: 0,
        });
        continue;
      }
      const siblings = await ChecklistItemModel.find({
        facultyId: item.facultyId,
        _id: { $ne: item._id },
        isActive: true,
      })
        .select('titleAr')
        .lean<Array<{ titleAr: string }>>();
      const duplicate = siblings.some(
        (row) =>
          ChecklistService.normalizeItemTitle(row.titleAr) ===
          ChecklistService.normalizeItemTitle(titleAr),
      );
      if (duplicate) {
        results.push({
          facultyId: item.facultyId.toHexString(),
          facultyNameAr,
          status: 'skipped',
          messageAr: 'في بند تاني بنفس الاسم عند الكلية دي، فما اتغيرش الاسم عندها.',
          slotCount: 0,
        });
        continue;
      }
      const beforeTitleAr = item.titleAr;
      item.titleAr = titleAr;
      await item.save();
      // Slot labels follow the definition; year/program sub-labels stay.
      await ChecklistSlotModel.updateMany(
        { facultyId: item.facultyId, itemKey: item.itemKey },
        { $set: { groupTitleAr: titleAr } },
      );
      await ChecklistSlotModel.updateMany(
        { facultyId: item.facultyId, itemKey: item.itemKey, subKey: '' },
        { $set: { titleAr } },
      );
      const slotCount = await ChecklistSlotModel.countDocuments({
        facultyId: item.facultyId,
        itemKey: item.itemKey,
        isActive: true,
      });
      results.push({
        facultyId: item.facultyId.toHexString(),
        facultyNameAr,
        status: 'done',
        messageAr: `اتغير اسم البند من «${beforeTitleAr}» لـ«${titleAr}».`,
        slotCount,
      });
      jobs.push(
        ...ChecklistService.itemEditJobs({
          actor: params.actor,
          req: params.req,
          action: 'CHECKLIST_ITEM_RENAMED',
          summaryAr: `غيّر المركز اسم بند «${beforeTitleAr}» لـ«${titleAr}» في ملف ${facultyNameAr}${params.scope === 'all' ? ' (ضمن تعديل لكل الكليات)' : ''}.`,
          itemId: item._id,
          facultyId: item.facultyId,
          itemTitleAr: titleAr,
          changeAr: `اتغير اسم بند «${beforeTitleAr}» في ملف كليتكم`,
          scope: params.scope,
          beforeState: { titleAr: beforeTitleAr },
          afterState: { titleAr },
        }),
      );
    }
    await enqueueOutboxJobs(jobs);
    return { action: 'renamed', scope: params.scope, titleAr, results };
  }

  static async removeItem(params: {
    actor: AuthenticatedActor;
    itemId: string;
    scope: ChecklistItemScope;
    req: Request;
  }): Promise<ChecklistItemEditResultDto> {
    assertCanEditChecklistItems(params.actor);
    const source = await ChecklistService.loadItemOr404(params.itemId);
    const { items, facultyById } = await ChecklistService.matchingItems(
      source,
      params.scope,
    );
    const results: ChecklistItemEditResultDto['results'] = [];
    const jobs: OutboxJobInput[] = [];

    for (const item of items) {
      const faculty = facultyById.get(item.facultyId.toHexString());
      const facultyNameAr = faculty?.nameAr ?? 'الكلية';
      if (!item.isActive) {
        results.push({
          facultyId: item.facultyId.toHexString(),
          facultyNameAr,
          status: 'skipped',
          messageAr: 'البند محذوف بالفعل عند الكلية دي.',
          slotCount: 0,
        });
        continue;
      }
      const slotCount = await ChecklistSlotModel.countDocuments({
        facultyId: item.facultyId,
        itemKey: item.itemKey,
        isActive: true,
      });
      item.isActive = false;
      item.removedAt = new Date();
      item.removedById = params.actor.objectId;
      await item.save();
      // Soft remove: slots leave the list and the percentage, but every
      // file, version, status and note stays for a later restore.
      await ChecklistSlotModel.updateMany(
        { facultyId: item.facultyId, itemKey: item.itemKey },
        { $set: { isActive: false } },
      );
      results.push({
        facultyId: item.facultyId.toHexString(),
        facultyNameAr,
        status: 'done',
        messageAr: `اتحذف البند وخرج ${slotCount} خانة من النسبة؛ الملفات محفوظة وتقدر تسترجعه في أي وقت.`,
        slotCount,
      });
      jobs.push(
        ...ChecklistService.itemEditJobs({
          actor: params.actor,
          req: params.req,
          action: 'CHECKLIST_ITEM_REMOVED',
          summaryAr: `حذف المركز بند «${item.titleAr}» من ملف ${facultyNameAr}${params.scope === 'all' ? ' (ضمن حذف من كل الكليات)' : ''}؛ الملفات محفوظة وقابلة للاسترجاع.`,
          itemId: item._id,
          facultyId: item.facultyId,
          itemTitleAr: item.titleAr,
          changeAr: 'اتحذف بند من ملف كليتكم',
          scope: params.scope,
          beforeState: { titleAr: item.titleAr, isActive: true, slotCount },
          afterState: { titleAr: item.titleAr, isActive: false },
        }),
      );
    }
    await enqueueOutboxJobs(jobs);
    return {
      action: 'removed',
      scope: params.scope,
      titleAr: source.titleAr,
      results,
    };
  }

  static async restoreItem(params: {
    actor: AuthenticatedActor;
    itemId: string;
    scope: ChecklistItemScope;
    req: Request;
  }): Promise<ChecklistItemEditResultDto> {
    assertCanEditChecklistItems(params.actor);
    const source = await ChecklistService.loadItemOr404(params.itemId);
    const { items, facultyById } = await ChecklistService.matchingItems(
      source,
      params.scope,
    );
    const results: ChecklistItemEditResultDto['results'] = [];
    const jobs: OutboxJobInput[] = [];

    for (const item of items) {
      const faculty = facultyById.get(item.facultyId.toHexString());
      const facultyNameAr = faculty?.nameAr ?? 'الكلية';
      if (item.isActive) {
        results.push({
          facultyId: item.facultyId.toHexString(),
          facultyNameAr,
          status: 'skipped',
          messageAr: 'البند موجود بالفعل عند الكلية دي.',
          slotCount: 0,
        });
        continue;
      }
      item.isActive = true;
      item.removedAt = null;
      item.removedById = null;
      await item.save();
      // Sync reactivates the preserved slots (files/statuses intact) and
      // creates any slot that appeared meanwhile (e.g. a new program).
      await ensureChecklistSlotsForFaculty(item.facultyId);
      const slotCount = await ChecklistSlotModel.countDocuments({
        facultyId: item.facultyId,
        itemKey: item.itemKey,
        isActive: true,
      });
      results.push({
        facultyId: item.facultyId.toHexString(),
        facultyNameAr,
        status: 'done',
        messageAr: `رجع البند بـ${slotCount} خانة بملفاتها وحالاتها زي ما كانت.`,
        slotCount,
      });
      jobs.push(
        ...ChecklistService.itemEditJobs({
          actor: params.actor,
          req: params.req,
          action: 'CHECKLIST_ITEM_RESTORED',
          summaryAr: `استرجع المركز بند «${item.titleAr}» في ملف ${facultyNameAr}${params.scope === 'all' ? ' (ضمن استرجاع لكل الكليات)' : ''}.`,
          itemId: item._id,
          facultyId: item.facultyId,
          itemTitleAr: item.titleAr,
          changeAr: 'رجع بند محذوف لملف كليتكم',
          scope: params.scope,
          beforeState: { titleAr: item.titleAr, isActive: false },
          afterState: { titleAr: item.titleAr, isActive: true, slotCount },
        }),
      );
    }
    await enqueueOutboxJobs(jobs);
    return {
      action: 'restored',
      scope: params.scope,
      titleAr: source.titleAr,
      results,
    };
  }

  /**
   * Set or clear (null) an item's OPTIONAL deadline, for this faculty
   * or every faculty. Percentage is unaffected; the faculty manager is
   * notified and the change is audited either way.
   */
  static async setItemDeadline(params: {
    actor: AuthenticatedActor;
    itemId: string;
    deadlineAt: string | null;
    scope: ChecklistItemScope;
    req: Request;
  }): Promise<ChecklistItemEditResultDto> {
    assertCanEditChecklistItems(params.actor);
    const source = await ChecklistService.loadItemOr404(params.itemId);
    const nextDeadline = params.deadlineAt
      ? checklistDeadlineToDate(params.deadlineAt)
      : null;
    const { items, facultyById } = await ChecklistService.matchingItems(
      source,
      params.scope,
    );
    const results: ChecklistItemEditResultDto['results'] = [];
    const jobs: OutboxJobInput[] = [];

    for (const item of items) {
      const faculty = facultyById.get(item.facultyId.toHexString());
      const facultyNameAr = faculty?.nameAr ?? 'الكلية';
      const beforeDeadline = item.deadlineAt
        ? new Date(item.deadlineAt)
        : null;
      const unchanged =
        (beforeDeadline === null && nextDeadline === null) ||
        (beforeDeadline !== null &&
          nextDeadline !== null &&
          beforeDeadline.getTime() === nextDeadline.getTime());
      if (unchanged) {
        results.push({
          facultyId: item.facultyId.toHexString(),
          facultyNameAr,
          status: 'skipped',
          messageAr: nextDeadline
            ? 'الموعد النهائي هو نفسه الحالي، فما اتغيرش حاجة.'
            : 'البند ده أصلاً من غير موعد نهائي، فما اتغيرش حاجة.',
          slotCount: 0,
        });
        continue;
      }
      item.deadlineAt = nextDeadline;
      await item.save();
      const slotCount = await ChecklistSlotModel.countDocuments({
        facultyId: item.facultyId,
        itemKey: item.itemKey,
        isActive: true,
      });
      const changeAr = nextDeadline
        ? beforeDeadline
          ? `اتغير الموعد النهائي للبند من ${formatDeadlineDateAr(beforeDeadline)} لـ${formatDeadlineDateAr(nextDeadline)}`
          : `اتحدد موعد نهائي للبند: ${formatDeadlineDateAr(nextDeadline)}`
        : 'اتشال الموعد النهائي من البند، وبقى من غير موعد';
      results.push({
        facultyId: item.facultyId.toHexString(),
        facultyNameAr,
        status: 'done',
        messageAr: `${changeAr}. النسبة مش هتتأثر.`,
        slotCount,
      });
      jobs.push(
        ...ChecklistService.itemEditJobs({
          actor: params.actor,
          req: params.req,
          action: nextDeadline
            ? 'CHECKLIST_ITEM_DEADLINE_SET'
            : 'CHECKLIST_ITEM_DEADLINE_CLEARED',
          summaryAr: nextDeadline
            ? `حدّد المركز موعداً نهائياً (${formatDeadlineDateAr(nextDeadline)}) لبند «${item.titleAr}» في ملف ${facultyNameAr}${params.scope === 'all' ? ' (ضمن تعديل لكل الكليات)' : ''}.`
            : `شال المركز الموعد النهائي من بند «${item.titleAr}» في ملف ${facultyNameAr}${params.scope === 'all' ? ' (ضمن تعديل لكل الكليات)' : ''}.`,
          itemId: item._id,
          facultyId: item.facultyId,
          itemTitleAr: item.titleAr,
          changeAr,
          scope: params.scope,
          beforeState: {
            titleAr: item.titleAr,
            deadlineAt: beforeDeadline
              ? beforeDeadline.toISOString()
              : null,
          },
          afterState: {
            titleAr: item.titleAr,
            deadlineAt: nextDeadline ? nextDeadline.toISOString() : null,
          },
          notifyKind: 'notify-checklist-deadline-changed',
        }),
      );
    }
    await enqueueOutboxJobs(jobs);
    return {
      action: 'deadline',
      scope: params.scope,
      titleAr: source.titleAr,
      results,
    };
  }
}
