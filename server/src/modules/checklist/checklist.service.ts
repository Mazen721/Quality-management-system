import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import {
  ALLOWED_FILE_FORMATS,
  API_ERROR_CODES,
  CHECKLIST_DOCUMENT_MAX_MB,
  CHECKLIST_FILE_FORMATS,
  CHECKLIST_ITEM_KEYS,
  CHECKLIST_STATUSES,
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
  type ChecklistHomeDto,
  type ChecklistItemKey,
  type ChecklistSlotDto,
  type ChecklistVersionDto,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import {
  getStorageProvider,
  getStorageProviderByName,
} from '../../providers/storage/storage.provider.js';
import { validateUploadedFileBuffer } from '../../providers/storage/file-validator.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import {
  FacultyModel,
  type FacultyRaw,
} from '../hierarchy/faculty.model.js';
import {
  ProgramModel,
  type ProgramRaw,
} from '../hierarchy/program.model.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UserModel } from '../users/user.model.js';
import {
  ChecklistFileVersionModel,
  type ChecklistFileVersionRaw,
} from './checklist-file-version.model.js';
import {
  ChecklistSlotModel,
  type ChecklistSlotDocument,
  type ChecklistSlotRaw,
} from './checklist-slot.model.js';

/**
 * 002-simplify-checklist service.
 *
 * Sync is lazy + idempotent: every checklist read first upserts any missing
 * slots ($setOnInsert only, so files/statuses are never wiped or duplicated),
 * and hierarchy create/update calls the same sync. An existing deployment
 * therefore self-heals on first visit after upgrade — no migration step.
 */

interface SlotSeed {
  facultyId: Types.ObjectId | null;
  programId: Types.ObjectId | null;
  itemKey: ChecklistItemKey;
  subKey: string;
  groupNumber: number;
  groupTitleAr: string;
  titleAr: string;
  sortOrder: number;
  fileKind: 'document' | 'video';
  countedInPercentage: boolean;
}

function buildFacultySlotSeeds(
  facultyId: Types.ObjectId,
  programs: readonly ProgramRaw[],
): SlotSeed[] {
  const seeds: SlotSeed[] = [];
  for (const item of CHECKLIST_TEMPLATE) {
    if (item.isUniversityPlan) continue;
    if (item.isProgramItem) {
      programs.forEach((program, index) => {
        seeds.push({
          facultyId,
          programId: program._id,
          itemKey: item.itemKey,
          subKey: program._id.toHexString(),
          groupNumber: item.groupNumber,
          groupTitleAr: item.titleAr,
          titleAr: program.nameAr,
          sortOrder: item.groupNumber * 100 + index,
          fileKind: item.fileKind,
          countedInPercentage: true,
        });
      });
      continue;
    }
    if (item.subLabels.length === 0) {
      seeds.push({
        facultyId,
        programId: null,
        itemKey: item.itemKey,
        subKey: '',
        groupNumber: item.groupNumber,
        groupTitleAr: item.titleAr,
        titleAr: item.titleAr,
        sortOrder: item.groupNumber * 100,
        fileKind: item.fileKind,
        countedInPercentage: true,
      });
    } else {
      item.subLabels.forEach((label, index) => {
        seeds.push({
          facultyId,
          programId: null,
          itemKey: item.itemKey,
          subKey: label,
          groupNumber: item.groupNumber,
          groupTitleAr: item.titleAr,
          titleAr: label,
          sortOrder: item.groupNumber * 100 + index,
          fileKind: item.fileKind,
          countedInPercentage: true,
        });
      });
    }
  }
  return seeds;
}

async function upsertSlotSeed(seed: SlotSeed): Promise<void> {
  await ChecklistSlotModel.updateOne(
    { facultyId: seed.facultyId, itemKey: seed.itemKey, subKey: seed.subKey },
    {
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
    { upsert: true },
  );
}

export async function ensureUniversityPlanSlot(): Promise<void> {
  const item = CHECKLIST_TEMPLATE[0];
  await upsertSlotSeed({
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
  });
}

export async function ensureChecklistSlotsForFaculty(
  facultyId: Types.ObjectId,
): Promise<void> {
  const programs = await ProgramModel.find({ facultyId, isActive: true })
    .sort({ nameAr: 1 })
    .lean<ProgramRaw[]>();
  const seeds = buildFacultySlotSeeds(facultyId, programs);
  for (const seed of seeds) {
    await upsertSlotSeed(seed);
  }
  // Slots of deactivated/removed programs: hide + uncount, keep file/status
  // so reactivation restores them exactly as they were.
  const activeProgramIds = programs.map((p) => p._id);
  await ChecklistSlotModel.updateMany(
    {
      facultyId,
      itemKey: CHECKLIST_ITEM_KEYS.PROGRAM,
      programId: { $nin: activeProgramIds },
      isActive: true,
    },
    { $set: { isActive: false } },
  );
}

export async function ensureAllChecklistSlots(): Promise<void> {
  await ensureUniversityPlanSlot();
  const faculties = await FacultyModel.find({ isActive: true })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>();
  for (const faculty of faculties) {
    await ensureChecklistSlotsForFaculty(faculty._id);
  }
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

function assertCanViewFaculty(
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

async function loadFacultyOr404(
  facultyId: string,
): Promise<FacultyRaw & { _id: Types.ObjectId }> {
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

async function mapSlotsToDto(
  slots: readonly ChecklistSlotRaw[],
): Promise<ChecklistSlotDto[]> {
  const versionIds = slots
    .map((s) => s.currentVersionId)
    .filter((id): id is Types.ObjectId => Boolean(id));
  const versions = versionIds.length
    ? await ChecklistFileVersionModel.find({ _id: { $in: versionIds } }).lean<
        ChecklistFileVersionRaw[]
      >()
    : [];
  const versionById = new Map(versions.map((v) => [v._id.toHexString(), v]));

  const uploaderIds = [
    ...new Set(versions.map((v) => v.uploadedById.toHexString())),
  ];
  const uploaders = uploaderIds.length
    ? await UserModel.find({ _id: { $in: uploaderIds } })
        .select('_id fullNameAr')
        .lean<Array<{ _id: Types.ObjectId; fullNameAr: string }>>()
    : [];
  const uploaderName = new Map(
    uploaders.map((u) => [u._id.toHexString(), u.fullNameAr]),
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
      itemKey: slot.itemKey as ChecklistItemKey,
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
            versionNumber: version.versionNumber,
            originalFilename: version.originalFilename,
            fileFormat: version.fileFormat as ChecklistFileFormat,
            byteSize: version.byteSize,
            uploadedAt: version.createdAt.toISOString(),
            uploadedByNameAr:
              uploaderName.get(version.uploadedById.toHexString()) ?? null,
            uploadNoteAr: version.uploadNoteAr ?? null,
          }
        : null,
      reviewNoteAr: slot.reviewNoteAr ?? null,
      reviewNoteAt: slot.reviewNoteAt ? slot.reviewNoteAt.toISOString() : null,
      updatedAt: slot.updatedAt.toISOString(),
    };
  });
}

function slotDisplayTitle(slot: ChecklistSlotRaw): string {
  return slot.subKey && slot.itemKey !== CHECKLIST_ITEM_KEYS.PROGRAM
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
  slot.currentVersionId = version._id;
  slot.lastUploadedAt = new Date();
  if (!isUniversityPlan) {
    // Any (re-)upload — including replacing an approved file — goes back
    // to waiting for the centre's review.
    slot.status = CHECKLIST_STATUSES.WAITING_REVIEW;
  }
  await slot.save();

  const faculty = slot.facultyId
    ? await FacultyModel.findById(slot.facultyId)
        .select('nameAr')
        .lean<{ nameAr: string }>()
    : null;
  const titleAr = slotDisplayTitle(slot.toObject());

  await AuditService.record({
    actor: toAuditActor(actor),
    action: isUniversityPlan
      ? 'CHECKLIST_UNIVERSITY_PLAN_UPLOADED'
      : 'CHECKLIST_FILE_UPLOADED',
    summaryAr: isUniversityPlan
      ? `رفع المركز الخطة الاستراتيجية للجامعة (إصدار ${versionNumber}).`
      : `رفعت ${faculty?.nameAr ?? 'الكلية'} ملف «${titleAr}» (إصدار ${versionNumber}).`,
    entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
    entityId: slot._id,
    facultyId: slot.facultyId,
    beforeState: { status: beforeStatus },
    afterState: { status: slot.status, versionNumber },
    req,
  });

  if (!isUniversityPlan && slot.facultyId) {
    await NotificationsService.notifyChecklistUploaded({
      slotId: slot._id,
      facultyId: slot.facultyId,
      facultyNameAr: faculty?.nameAr ?? 'الكلية',
      itemTitleAr: titleAr,
      versionNumber,
    }).catch(() => undefined);
  }

  const [dto] = await mapSlotsToDto([slot.toObject()]);
  return dto;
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
    await ensureAllChecklistSlots();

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
    await ensureUniversityPlanSlot();
    await ensureChecklistSlotsForFaculty(faculty._id);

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
    return {
      facultyId: faculty._id.toHexString(),
      facultyNameAr: faculty.nameAr,
      counts: computeChecklistCounts(facultySlots),
      slots: await mapSlotsToDto(ordered),
      permissions: {
        canUpload:
          actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
          Boolean(actor.facultyObjectId?.equals(faculty._id)),
        canReview: actor.role === USER_ROLES.CENTER_ADMIN,
        canUploadUniversityPlan: actor.role === USER_ROLES.CENTER_ADMIN,
      },
    };
  }

  static async uploadToSlot(params: {
    actor: AuthenticatedActor;
    slotId: string;
    file: { buffer: Buffer; originalname: string };
    noteAr?: string | null;
    req: Request;
  }): Promise<ChecklistSlotDto> {
    const { actor, file, req } = params;
    const slot = await loadSlotOr404(params.slotId);
    const isUniversityPlan = assertCanUploadToSlot(actor, slot);

    const validated = await validateChecklistFile({
      slot: slot.toObject(),
      buffer: file.buffer,
      originalFilename: file.originalname,
    });

    const latest = await ChecklistFileVersionModel.findOne({ slotId: slot._id })
      .sort({ versionNumber: -1 })
      .select('versionNumber')
      .lean<{ versionNumber: number }>();
    const versionNumber = (latest?.versionNumber ?? 0) + 1;

    const storage = getStorageProvider();
    const logicalKey = `checklist/${slot._id.toHexString()}/v${versionNumber}-${randomUUID()}.${validated.extension}`;
    const put = await storage.putBuffer(logicalKey, file.buffer);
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

    slot.status = CHECKLIST_STATUSES.APPROVED;
    await slot.save();
    const titleAr = slotDisplayTitle(slot.toObject());

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'CHECKLIST_SLOT_APPROVED',
      summaryAr: `اعتمد المركز بند «${titleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: slot._id,
      facultyId: slot.facultyId,
      beforeState: { status: CHECKLIST_STATUSES.WAITING_REVIEW },
      afterState: { status: slot.status },
      req,
    });

    if (slot.facultyId) {
      await NotificationsService.notifyChecklistApproved({
        slotId: slot._id,
        facultyId: slot.facultyId,
        itemTitleAr: titleAr,
      }).catch(() => undefined);
    }

    const [dto] = await mapSlotsToDto([slot.toObject()]);
    return dto;
  }

  static async requestModification(params: {
    actor: AuthenticatedActor;
    slotId: string;
    noteAr: string;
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

    slot.status = CHECKLIST_STATUSES.NEEDS_MODIFICATION;
    slot.reviewNoteAr = params.noteAr;
    slot.reviewNoteAt = new Date();
    slot.reviewNoteById = actor.objectId;
    await slot.save();
    const titleAr = slotDisplayTitle(slot.toObject());

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'CHECKLIST_MODIFICATION_REQUESTED',
      summaryAr: `طلب المركز تعديل بند «${titleAr}»: ${params.noteAr}`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: slot._id,
      facultyId: slot.facultyId,
      beforeState: { status: CHECKLIST_STATUSES.WAITING_REVIEW },
      afterState: { status: slot.status, reviewNoteAr: params.noteAr },
      req,
    });

    if (slot.facultyId) {
      await NotificationsService.notifyChecklistModificationRequested({
        slotId: slot._id,
        facultyId: slot.facultyId,
        itemTitleAr: titleAr,
        noteAr: params.noteAr,
      }).catch(() => undefined);
    }

    const [dto] = await mapSlotsToDto([slot.toObject()]);
    return dto;
  }

  static async listVersions(
    actor: AuthenticatedActor,
    slotId: string,
  ): Promise<ChecklistVersionDto[]> {
    const slot = await loadSlotOr404(slotId);
    if (slot.facultyId) {
      assertCanViewFaculty(actor, slot.facultyId);
    } else if (
      actor.role !== USER_ROLES.CENTER_ADMIN &&
      actor.role !== USER_ROLES.REVIEWER &&
      actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR
    ) {
      throw forbidden('عرض الخطة الاستراتيجية للجامعة متاح للمركز والكليات.');
    }

    const versions = await ChecklistFileVersionModel.find({ slotId: slot._id })
      .sort({ versionNumber: -1 })
      .lean<ChecklistFileVersionRaw[]>();
    const uploaderIds = [
      ...new Set(versions.map((v) => v.uploadedById.toHexString())),
    ];
    const uploaders = uploaderIds.length
      ? await UserModel.find({ _id: { $in: uploaderIds } })
          .select('_id fullNameAr')
          .lean<Array<{ _id: Types.ObjectId; fullNameAr: string }>>()
      : [];
    const names = new Map(
      uploaders.map((u) => [u._id.toHexString(), u.fullNameAr]),
    );

    return versions.map((v) => ({
      versionNumber: v.versionNumber,
      originalFilename: v.originalFilename,
      fileFormat: v.fileFormat as ChecklistFileFormat,
      byteSize: v.byteSize,
      uploadedAt: v.createdAt.toISOString(),
      uploadedByNameAr: names.get(v.uploadedById.toHexString()) ?? null,
      uploadNoteAr: v.uploadNoteAr ?? null,
      isCurrent: Boolean(slot.currentVersionId?.equals(v._id)),
    }));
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
    const { actor } = params;
    const slot = await loadSlotOr404(params.slotId);
    if (slot.facultyId) {
      assertCanViewFaculty(actor, slot.facultyId);
    } else if (
      actor.role !== USER_ROLES.CENTER_ADMIN &&
      actor.role !== USER_ROLES.REVIEWER &&
      actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR
    ) {
      throw forbidden('عرض الخطة الاستراتيجية للجامعة متاح للمركز والكليات.');
    }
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
      .lean<ChecklistFileVersionRaw & { storageKey: string }>();
    if (!version) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'ملف البند غير موجود.',
      });
    }
    const storage = getStorageProviderByName(version.storageProvider);
    if (!storage.createSignedDownloadUrl) {
      return { url: null, expiresAt: null };
    }
    if (!(await storage.exists(version.storageKey))) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr:
          'ملف البند غير متاح حاليًا على وحدة التخزين؛ لو النشر لسه من غير Cloudinary فالملفات المؤقتة ممكن تضيع مع إعادة النشر.',
      });
    }
    const signed = await storage.createSignedDownloadUrl(version.storageKey);
    return signed
      ? { url: signed.url, expiresAt: signed.expiresAt.toISOString() }
      : { url: null, expiresAt: null };
  }

  static async downloadCurrentFile(params: {
    actor: AuthenticatedActor;
    slotId: string;
    res: Response;
  }): Promise<void> {
    const { actor, res } = params;
    const slot = await loadSlotOr404(params.slotId);
    if (slot.facultyId) {
      assertCanViewFaculty(actor, slot.facultyId);
    } else if (
      actor.role !== USER_ROLES.CENTER_ADMIN &&
      actor.role !== USER_ROLES.REVIEWER &&
      actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR
    ) {
      throw forbidden('عرض الخطة الاستراتيجية للجامعة متاح للمركز والكليات.');
    }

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
      .lean<ChecklistFileVersionRaw & { storageKey: string }>();
    if (!version) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'ملف البند غير موجود.',
      });
    }

    const storage = getStorageProviderByName(version.storageProvider);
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
}
