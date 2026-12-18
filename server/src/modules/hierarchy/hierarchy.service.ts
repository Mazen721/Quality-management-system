import type { Request } from 'express';
import type { Types } from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  type CreateFacultyInput,
  type CreateProgramInput,
  type FacultyDto,
  type FacultyListQuery,
  type ProgramDto,
  type ProgramFacultySummaryDto,
  type ProgramListQuery,
  type UpdateFacultyInput,
  type UpdateProgramInput,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { buildScopeFilter } from '../../middlewares/rbac.middleware.js';
import { buildPaginationMeta, type PaginationMeta } from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { escapeRegex } from '../../utils/regex.js';
import { hasReferencingDocument } from '../../utils/reference-guard.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import {
  ensureChecklistSlotsForFaculty,
  prepareChecklistSlotsForDeletion,
} from '../checklist/checklist.service.js';
import { EventsService } from '../events/events.service.js';
import {
  FacultyModel,
  type FacultyDocument,
  type FacultyRaw,
} from './faculty.model.js';
import {
  ProgramModel,
  type ProgramDocument,
  type ProgramRaw,
} from './program.model.js';

function mapFacultyToDto(doc: FacultyRaw | FacultyDocument): FacultyDto {
  return {
    id: doc._id.toHexString(),
    nameAr: doc.nameAr,
    code: doc.code,
    descriptionAr: doc.descriptionAr ?? null,
    isActive: doc.isActive,
    createdById: doc.createdById.toHexString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function isPopulatedProgramFaculty(
  value: unknown,
): value is { _id: FacultyDocument['_id']; nameAr: string; code: string; isActive: boolean } {
  return (
    value !== null &&
    typeof value === 'object' &&
    'nameAr' in value &&
    'code' in value
  );
}

function mapProgramToDto(doc: ProgramRaw | ProgramDocument): ProgramDto {
  let facultyId: string;
  let faculty: ProgramFacultySummaryDto | null = null;

  if (isPopulatedProgramFaculty(doc.facultyId)) {
    facultyId = doc.facultyId._id.toHexString();
    faculty = {
      id: facultyId,
      nameAr: doc.facultyId.nameAr,
      code: doc.facultyId.code,
      isActive: doc.facultyId.isActive,
    };
  } else {
    facultyId = doc.facultyId.toHexString();
  }

  return {
    id: doc._id.toHexString(),
    facultyId,
    faculty,
    nameAr: doc.nameAr,
    code: doc.code,
    degreeTypeAr: doc.degreeTypeAr ?? 'بكالوريوس',
    isActive: doc.isActive,
    createdById: doc.createdById.toHexString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

const FACULTY_DELETE_BLOCKED_MESSAGE =
  'لا يمكن حذف الكلية لوجود برامج أو مستخدمين أو تسليمات مرتبطة بها؛ يرجى تعطيل الكلية بدلاً من الحذف.';
const PROGRAM_DELETE_BLOCKED_MESSAGE =
  'لا يمكن حذف البرنامج الأكاديمي لوجود أحداث أو تسليمات مرتبطة به؛ يرجى تعطيل البرنامج بدلاً من الحذف.';

/**
 * Run the same reference checks as the model delete guard BEFORE deleting
 * empty auto-created slots, so a blocked 409 delete never partially mutates.
 */
async function assertFacultyHasNoReferences(
  facultyId: Types.ObjectId,
): Promise<void> {
  const checks: Array<Record<string, unknown>> = [
    { facultyId },
    { facultyId },
    { targetFacultyId: facultyId },
    { facultyId },
    { facultyId, currentVersionId: { $ne: null } },
  ];
  const collections = [
    'programs',
    'users',
    'events',
    'submissions',
    'checklist_slots',
  ];
  for (let i = 0; i < collections.length; i += 1) {
    if (await hasReferencingDocument(collections[i], checks[i])) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.ENTITY_HAS_HISTORY,
        messageAr: FACULTY_DELETE_BLOCKED_MESSAGE,
      });
    }
  }
}

async function assertProgramHasNoReferences(
  programId: Types.ObjectId,
): Promise<void> {
  const checks: Array<Record<string, unknown>> = [
    { targetProgramId: programId },
    { programId },
    { programId, currentVersionId: { $ne: null } },
  ];
  const collections = ['events', 'submissions', 'checklist_slots'];
  for (let i = 0; i < collections.length; i += 1) {
    if (await hasReferencingDocument(collections[i], checks[i])) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.ENTITY_HAS_HISTORY,
        messageAr: PROGRAM_DELETE_BLOCKED_MESSAGE,
      });
    }
  }
}

export class HierarchyService {
  static async listFaculties(
    actor: AuthenticatedActor,
    query: FacultyListQuery,
  ): Promise<{ items: FacultyDto[]; meta: PaginationMeta }> {
    const scopeFilter = await buildScopeFilter(actor, 'FACULTY');
    const filter: Record<string, unknown> = { ...scopeFilter };

    if (query.isActive !== undefined) {
      filter.isActive = query.isActive;
    }
    if (query.search) {
      const pattern = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ nameAr: pattern }, { code: pattern }];
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total] = await Promise.all([
      FacultyModel.find(filter)
        .sort({ isActive: -1, nameAr: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean<FacultyRaw[]>(),
      FacultyModel.countDocuments(filter),
    ]);

    return {
      items: docs.map(mapFacultyToDto),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async createFaculty(
    actor: AuthenticatedActor,
    input: CreateFacultyInput,
    req: Request,
  ): Promise<FacultyDto> {
    const existing = await FacultyModel.findOne({
      $or: [{ code: input.code }, { nameAr: input.nameAr }],
    }).lean();

    if (existing) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'يوجد كلية مسجلة بنفس الاسم أو الرمز التعريفي.',
      });
    }

    const created = await FacultyModel.create({
      nameAr: input.nameAr,
      code: input.code,
      descriptionAr: input.descriptionAr ?? null,
      isActive: true,
      createdById: actor.objectId,
    });

    const dto = mapFacultyToDto(created);
    await EventsService.syncNeverPublishedDraftEvents();
    await ensureChecklistSlotsForFaculty(created._id);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'FACULTY_CREATED',
      summaryAr: `تم إنشاء كلية «${created.nameAr}» (${created.code}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.FACULTY,
      entityId: dto.id,
      facultyId: created._id,
      afterState: dto as unknown as Record<string, unknown>,
      req,
    });

    return dto;
  }

  static async updateFaculty(
    actor: AuthenticatedActor,
    facultyId: string,
    input: UpdateFacultyInput,
    req: Request,
  ): Promise<FacultyDto> {
    const faculty = await FacultyModel.findById(facultyId);
    if (!faculty) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الكلية المطلوبة غير موجودة.',
      });
    }

    const beforeDto = mapFacultyToDto(faculty);

    if (input.nameAr !== undefined) faculty.nameAr = input.nameAr;
    if (input.code !== undefined) faculty.code = input.code;
    if (input.descriptionAr !== undefined) {
      faculty.descriptionAr = input.descriptionAr;
    }
    if (input.isActive !== undefined) faculty.isActive = input.isActive;

    await faculty.save();
    if (input.isActive !== undefined) {
      await EventsService.syncNeverPublishedDraftEvents();
    }
    await ensureChecklistSlotsForFaculty(faculty._id);
    const afterDto = mapFacultyToDto(faculty);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'FACULTY_UPDATED',
      summaryAr: `تم تحديث بيانات كلية «${faculty.nameAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.FACULTY,
      entityId: afterDto.id,
      facultyId: faculty._id,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: afterDto as unknown as Record<string, unknown>,
      req,
    });

    return afterDto;
  }

  static async deleteFaculty(
    actor: AuthenticatedActor,
    facultyId: string,
    req: Request,
  ): Promise<void> {
    const faculty = await FacultyModel.findById(facultyId);
    if (!faculty) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الكلية المطلوبة غير موجودة.',
      });
    }

    const beforeDto = mapFacultyToDto(faculty);
    await assertFacultyHasNoReferences(faculty._id);
    await prepareChecklistSlotsForDeletion({ facultyId: faculty._id });
    await FacultyModel.findOneAndDelete({ _id: faculty._id });

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'FACULTY_DELETED',
      summaryAr: `تم حذف كلية «${faculty.nameAr}» (${faculty.code}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.FACULTY,
      entityId: beforeDto.id,
      facultyId: faculty._id,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      req,
    });
  }

  static async listPrograms(
    actor: AuthenticatedActor,
    query: ProgramListQuery,
  ): Promise<{ items: ProgramDto[]; meta: PaginationMeta }> {
    const scopeFilter = await buildScopeFilter(actor, 'PROGRAM');
    const filter: Record<string, unknown> = { ...scopeFilter };

    if (query.facultyId && !('facultyId' in scopeFilter)) {
      filter.facultyId = query.facultyId;
    }
    if (query.isActive !== undefined) {
      filter.isActive = query.isActive;
    }
    if (query.search) {
      const pattern = new RegExp(escapeRegex(query.search), 'i');
      filter.$or = [{ nameAr: pattern }, { code: pattern }];
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total] = await Promise.all([
      ProgramModel.find(filter)
        .populate('facultyId', 'nameAr code isActive')
        .sort({ isActive: -1, nameAr: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean<ProgramRaw[]>(),
      ProgramModel.countDocuments(filter),
    ]);

    return {
      items: docs.map(mapProgramToDto),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async createProgram(
    actor: AuthenticatedActor,
    input: CreateProgramInput,
    req: Request,
  ): Promise<ProgramDto> {
    const faculty = await FacultyModel.findById(input.facultyId).lean();
    if (!faculty) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الكلية التابعة للبرنامج غير موجودة.',
      });
    }
    if (!faculty.isActive) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'لا يمكن إضافة برنامج أكاديمي لكلية معطلة.',
      });
    }

    const created = await ProgramModel.create({
      facultyId: input.facultyId,
      nameAr: input.nameAr,
      code: input.code,
      degreeTypeAr: input.degreeTypeAr,
      isActive: true,
      createdById: actor.objectId,
    });

    const populated = await ProgramModel.findById(created._id)
      .populate('facultyId', 'nameAr code isActive')
      .lean<ProgramRaw | null>();

    const dto = mapProgramToDto(populated ?? created);
    await EventsService.syncNeverPublishedDraftEvents();
    await ensureChecklistSlotsForFaculty(created.facultyId);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'PROGRAM_CREATED',
      summaryAr: `تم إنشاء البرنامج الأكاديمي «${created.nameAr}» (${created.code}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.PROGRAM,
      entityId: dto.id,
      facultyId: created.facultyId,
      afterState: dto as unknown as Record<string, unknown>,
      req,
    });

    return dto;
  }

  static async updateProgram(
    actor: AuthenticatedActor,
    programId: string,
    input: UpdateProgramInput,
    req: Request,
  ): Promise<ProgramDto> {
    const program = await ProgramModel.findById(programId);
    if (!program) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'البرنامج الأكاديمي المطلوب غير موجود.',
      });
    }

    const beforeDto = mapProgramToDto(program);

    if (input.nameAr !== undefined) program.nameAr = input.nameAr;
    if (input.code !== undefined) program.code = input.code;
    if (input.degreeTypeAr !== undefined) {
      program.degreeTypeAr = input.degreeTypeAr;
    }
    if (input.isActive !== undefined) program.isActive = input.isActive;

    await program.save();
    if (input.isActive !== undefined) {
      await EventsService.syncNeverPublishedDraftEvents();
    }
    await ensureChecklistSlotsForFaculty(program.facultyId);

    const populated = await ProgramModel.findById(program._id)
      .populate('facultyId', 'nameAr code isActive')
      .lean<ProgramRaw | null>();

    const afterDto = mapProgramToDto(populated ?? program);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'PROGRAM_UPDATED',
      summaryAr: `تم تحديث بيانات البرنامج الأكاديمي «${program.nameAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.PROGRAM,
      entityId: afterDto.id,
      facultyId: program.facultyId,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: afterDto as unknown as Record<string, unknown>,
      req,
    });

    return afterDto;
  }

  static async deleteProgram(
    actor: AuthenticatedActor,
    programId: string,
    req: Request,
  ): Promise<void> {
    const program = await ProgramModel.findById(programId);
    if (!program) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'البرنامج الأكاديمي المطلوب غير موجود.',
      });
    }

    const beforeDto = mapProgramToDto(program);
    await assertProgramHasNoReferences(program._id);
    await prepareChecklistSlotsForDeletion({ programId: program._id });
    await ProgramModel.findOneAndDelete({ _id: program._id });
    await ensureChecklistSlotsForFaculty(program.facultyId);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'PROGRAM_DELETED',
      summaryAr: `تم حذف البرنامج الأكاديمي «${program.nameAr}» (${program.code}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.PROGRAM,
      entityId: beforeDto.id,
      facultyId: program.facultyId,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      req,
    });
  }
}
