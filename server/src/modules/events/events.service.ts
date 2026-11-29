import type { Request } from 'express';
import mongoose, { type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  EVENT_SCOPES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_STATUSES,
  SUBMISSION_TARGET_TYPES,
  USER_ROLES,
  type CreateEventInput,
  type EventDetailDto,
  type EventDto,
  type EventListQuery,
  type EventScope,
  type SubmissionTargetType,
  type SyncTargetsResultDto,
  type UpdateEventClosureInput,
  type UpdateEventInput,
  type UpdateEventVisibilityInput,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { SocketProvider } from '../../providers/socket/socket.provider.js';
import { buildPaginationMeta, type PaginationMeta } from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { escapeRegex } from '../../utils/regex.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { ProgramModel } from '../hierarchy/program.model.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SubmissionModel } from '../submissions/submission.model.js';
import {
  computeEventProgress,
  mapEventDetailToDto,
  mapEventToDto,
  type EventMapperInput,
  type SubmissionSlotMapperInput,
} from './event.mapper.js';
import { EventModel, type EventDocument } from './event.model.js';

interface TargetSlotSeed {
  targetType: SubmissionTargetType;
  facultyId: Types.ObjectId;
  programId: Types.ObjectId | null;
}

interface ResolvedScopeTargets {
  targetFacultyId: Types.ObjectId | null;
  targetProgramId: Types.ObjectId | null;
  slots: TargetSlotSeed[];
}

async function resolveActiveUniversityFacultySlots(): Promise<TargetSlotSeed[]> {
  const activeFaculties = await FacultyModel.find({ isActive: true })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>();

  return activeFaculties.map((faculty) => ({
    targetType: SUBMISSION_TARGET_TYPES.FACULTY,
    facultyId: faculty._id,
    programId: null,
  }));
}

async function resolveActiveAllProgramSlots(): Promise<TargetSlotSeed[]> {
  const activeFaculties = await FacultyModel.find({ isActive: true })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>();
  if (activeFaculties.length === 0) {
    return [];
  }

  const activeFacultyIds = activeFaculties.map((f) => f._id);
  const activePrograms = await ProgramModel.find({
    isActive: true,
    facultyId: { $in: activeFacultyIds },
  })
    .select('_id facultyId')
    .lean<Array<{ _id: Types.ObjectId; facultyId: Types.ObjectId }>>();

  return activePrograms.map((program) => ({
    targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
    facultyId: program.facultyId,
    programId: program._id,
  }));
}

async function resolveSingleFacultyTargets(
  facultyIdInput: string | null | undefined,
): Promise<ResolvedScopeTargets> {
  if (!facultyIdInput) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'يجب تحديد الكلية المستهدفة عند اختيار نطاق «كلية بعينها».',
    });
  }

  const faculty = await FacultyModel.findById(facultyIdInput)
    .select('_id isActive')
    .lean<{ _id: Types.ObjectId; isActive: boolean } | null>();

  if (!faculty) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الكلية المستهدفة غير موجودة.',
    });
  }
  if (!faculty.isActive) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'الكلية المستهدفة معطلة حالياً ولا يمكن إنشاء حدث لها.',
    });
  }

  return {
    targetFacultyId: faculty._id,
    targetProgramId: null,
    slots: [
      {
        targetType: SUBMISSION_TARGET_TYPES.FACULTY,
        facultyId: faculty._id,
        programId: null,
      },
    ],
  };
}

async function resolveSingleProgramTargets(
  programIdInput: string | null | undefined,
  facultyIdInput: string | null | undefined,
): Promise<ResolvedScopeTargets> {
  if (!programIdInput) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'يجب تحديد البرنامج الأكاديمي المستهدف عند اختيار نطاق «برنامج بعينه».',
    });
  }

  const program = await ProgramModel.findById(programIdInput)
    .select('_id facultyId isActive')
    .lean<{
      _id: Types.ObjectId;
      facultyId: Types.ObjectId;
      isActive: boolean;
    } | null>();

  if (!program) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'البرنامج الأكاديمي المستهدف غير موجود.',
    });
  }
  if (!program.isActive) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'البرنامج الأكاديمي المستهدف معطل حالياً.',
    });
  }
  if (facultyIdInput && facultyIdInput !== program.facultyId.toHexString()) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'البرنامج الأكاديمي المختار لا يتبع الكلية المحددة.',
    });
  }

  const parentFaculty = await FacultyModel.findById(program.facultyId)
    .select('_id isActive')
    .lean<{ _id: Types.ObjectId; isActive: boolean } | null>();

  if (!parentFaculty || !parentFaculty.isActive) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'الكلية الأم للبرنامج المختار غير نشطة حالياً.',
    });
  }

  return {
    targetFacultyId: program.facultyId,
    targetProgramId: program._id,
    slots: [
      {
        targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
        facultyId: program.facultyId,
        programId: program._id,
      },
    ],
  };
}

async function resolveTargetsForScope(
  scope: EventScope,
  targetFacultyId?: string | null,
  targetProgramId?: string | null,
): Promise<ResolvedScopeTargets> {
  if (scope === EVENT_SCOPES.SINGLE_FACULTY) {
    return resolveSingleFacultyTargets(targetFacultyId);
  }
  if (scope === EVENT_SCOPES.SINGLE_PROGRAM) {
    return resolveSingleProgramTargets(targetProgramId, targetFacultyId);
  }

  if (targetFacultyId || targetProgramId) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'لا يجوز تحديد كلية أو برنامج مفرد لنطاق عام.',
    });
  }

  const slots =
    scope === EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES
      ? await resolveActiveUniversityFacultySlots()
      : await resolveActiveAllProgramSlots();

  return {
    targetFacultyId: null,
    targetProgramId: null,
    slots,
  };
}

async function upsertMissingSubmissionSlots(
  eventId: Types.ObjectId,
  slots: readonly TargetSlotSeed[],
): Promise<number> {
  if (slots.length === 0) {
    return 0;
  }

  const operations = slots.map((slot) => ({
    updateOne: {
      filter: {
        eventId,
        targetType: slot.targetType,
        facultyId: slot.facultyId,
        programId: slot.programId,
      },
      update: {
        $setOnInsert: {
          eventId,
          targetType: slot.targetType,
          facultyId: slot.facultyId,
          programId: slot.programId,
          status: SUBMISSION_STATUSES.REQUIRED,
          currentVersionNumber: 0,
          currentVersionId: null,
          assignedReviewerId: null,
          previousReviewerId: null,
          requiresReviewerReassignment: false,
          reviewedVersionNumber: null,
          reviewedByReviewerId: null,
          reviewedAt: null,
          finallyApprovedById: null,
          finallyApprovedAt: null,
          lastUploadedAt: null,
        },
      },
      upsert: true,
    },
  }));

  const bulkResult = await SubmissionModel.bulkWrite(operations, {
    ordered: false,
  });
  return bulkResult.upsertedCount;
}

async function pruneUnsubmittedDraftSlots(
  eventId: Types.ObjectId,
  slots: readonly TargetSlotSeed[],
): Promise<void> {
  const facultyTargetIds = slots
    .filter((s) => s.targetType === SUBMISSION_TARGET_TYPES.FACULTY)
    .map((s) => s.facultyId);
  const programTargetIds = slots
    .filter((s) => s.targetType === SUBMISSION_TARGET_TYPES.PROGRAM && s.programId !== null)
    .map((s) => s.programId as Types.ObjectId);

  const staleSlotConditions: Record<string, unknown>[] = [];
  if (facultyTargetIds.length > 0) {
    staleSlotConditions.push({
      targetType: SUBMISSION_TARGET_TYPES.FACULTY,
      facultyId: { $nin: facultyTargetIds },
    });
  } else {
    staleSlotConditions.push({ targetType: SUBMISSION_TARGET_TYPES.FACULTY });
  }

  if (programTargetIds.length > 0) {
    staleSlotConditions.push({
      targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
      programId: { $nin: programTargetIds },
    });
  } else {
    staleSlotConditions.push({ targetType: SUBMISSION_TARGET_TYPES.PROGRAM });
  }

  await SubmissionModel.deleteMany({
    eventId,
    status: SUBMISSION_STATUSES.REQUIRED,
    currentVersionNumber: 0,
    $or: staleSlotConditions,
  });
}

async function loadPopulatedEventById(
  eventId: string | Types.ObjectId,
): Promise<EventMapperInput | null> {
  return EventModel.findById(eventId)
    .populate('targetFacultyId', 'nameAr code isActive')
    .populate('targetProgramId', 'facultyId nameAr code isActive')
    .lean<EventMapperInput | null>();
}

async function requirePopulatedEventById(
  eventId: string | Types.ObjectId,
): Promise<EventMapperInput> {
  const event = await loadPopulatedEventById(eventId);
  if (!event) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الحدث المطلوب غير موجود.',
    });
  }
  return event;
}

async function loadScopedEventSlots(
  eventId: Types.ObjectId,
  actor: AuthenticatedActor,
): Promise<SubmissionSlotMapperInput[]> {
  const slotFilter: Record<string, unknown> = { eventId };
  if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    if (!actor.facultyObjectId) {
      return [];
    }
    slotFilter.facultyId = actor.facultyObjectId;
  }

  return SubmissionModel.find(slotFilter)
    .populate('facultyId', 'nameAr code isActive')
    .populate('programId', 'facultyId nameAr code isActive')
    .sort({ targetType: 1, createdAt: 1 })
    .lean<SubmissionSlotMapperInput[]>();
}

async function loadEventAudienceIds(eventId: Types.ObjectId): Promise<{
  targetedFacultyObjectIds: Types.ObjectId[];
  targetedFacultyIds: string[];
  assignedReviewerObjectIds: Types.ObjectId[];
  assignedReviewerIds: string[];
}> {
  const slots = await SubmissionModel.find({ eventId })
    .select('facultyId assignedReviewerId')
    .lean<
      Array<{
        facultyId: Types.ObjectId;
        assignedReviewerId?: Types.ObjectId | null;
      }>
    >();

  const facultyMap = new Map<string, Types.ObjectId>();
  const reviewerMap = new Map<string, Types.ObjectId>();

  for (const slot of slots) {
    facultyMap.set(slot.facultyId.toHexString(), slot.facultyId);
    if (slot.assignedReviewerId) {
      reviewerMap.set(
        slot.assignedReviewerId.toHexString(),
        slot.assignedReviewerId,
      );
    }
  }

  return {
    targetedFacultyObjectIds: [...facultyMap.values()],
    targetedFacultyIds: [...facultyMap.keys()],
    assignedReviewerObjectIds: [...reviewerMap.values()],
    assignedReviewerIds: [...reviewerMap.keys()],
  };
}

function emitEventRealtimeUpdates(params: {
  eventId: string;
  isVisibleToUnits: boolean;
  isClosed: boolean;
  updatedAt: string;
  targetedFacultyIds: readonly string[];
  assignedReviewerIds: readonly string[];
  visibilityTransitionedToHidden?: boolean;
}): void {
  const {
    eventId,
    isVisibleToUnits,
    isClosed,
    updatedAt,
    targetedFacultyIds,
    assignedReviewerIds,
    visibilityTransitionedToHidden,
  } = params;

  SocketProvider.emitEventUpdated({
    payload: {
      eventId,
      isVisibleToUnits,
      isClosed,
      updatedAt,
    },
    targetedFacultyIds,
    assignedReviewerIds,
    visibilityTransitionedToHidden,
  });

  const notifyUnits = isVisibleToUnits || visibilityTransitionedToHidden === true;
  SocketProvider.emitDashboardInvalidate({
    payload: { scope: 'UNIVERSITY' },
    isVisibleToUnits: notifyUnits,
  });
  if (notifyUnits) {
    for (const facultyId of targetedFacultyIds) {
      SocketProvider.emitDashboardInvalidate({
        payload: { scope: 'FACULTY', facultyId },
        isVisibleToUnits: true,
      });
    }
  }
}

function buildListFilter(
  query: EventListQuery,
  actor: AuthenticatedActor,
  scopedEventIds?: Types.ObjectId[],
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    filter.isVisibleToUnits = true;
    filter._id = { $in: scopedEventIds ?? [] };
  } else if (query.isVisibleToUnits !== undefined) {
    filter.isVisibleToUnits = query.isVisibleToUnits;
  }

  if (query.priority) {
    filter.priority = query.priority;
  }
  if (query.isClosed !== undefined) {
    filter.isClosed = query.isClosed;
  }
  if (query.scope) {
    filter.scope = query.scope;
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [
      { titleAr: pattern },
      { documentCategoryAr: pattern },
      { descriptionAr: pattern },
    ];
  }

  return filter;
}

function assertMutableScopeIfPublished(
  event: EventDocument,
  input: UpdateEventInput,
): boolean {
  const scopeChanged = input.scope !== undefined && input.scope !== event.scope;
  const facultyChanged =
    input.targetFacultyId !== undefined &&
    input.targetFacultyId !== (event.targetFacultyId?.toHexString() ?? null);
  const programChanged =
    input.targetProgramId !== undefined &&
    input.targetProgramId !== (event.targetProgramId?.toHexString() ?? null);

  if (!scopeChanged && !facultyChanged && !programChanged) {
    return false;
  }

  if (event.hasBeenPublished) {
    throw new AppError({
      statusCode: 409,
      code: API_ERROR_CODES.STATE_CONFLICT,
      messageAr: 'لا يمكن تعديل نطاق الحدث أو جهاته المستهدفة بعد نشره لأول مرة.',
    });
  }

  return true;
}

export class EventsService {
  static async listEvents(
    actor: AuthenticatedActor,
    query: EventListQuery,
  ): Promise<{ items: EventDto[]; meta: PaginationMeta }> {
    let scopedEventIds: Types.ObjectId[] | undefined;

    if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR) {
      if (query.isVisibleToUnits === false || !actor.facultyObjectId) {
        return {
          items: [],
          meta: buildPaginationMeta(query.page, query.limit, 0),
        };
      }
      scopedEventIds = await SubmissionModel.distinct('eventId', {
        facultyId: actor.facultyObjectId,
      });
      if (scopedEventIds.length === 0) {
        return {
          items: [],
          meta: buildPaginationMeta(query.page, query.limit, 0),
        };
      }
    }

    const filter = buildListFilter(query, actor, scopedEventIds);
    const skip = (query.page - 1) * query.limit;

    const [events, total] = await Promise.all([
      EventModel.find(filter)
        .populate('targetFacultyId', 'nameAr code isActive')
        .populate('targetProgramId', 'facultyId nameAr code isActive')
        .sort({ isClosed: 1, dueDate: 1, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<EventMapperInput[]>(),
      EventModel.countDocuments(filter),
    ]);

    const eventIds = events.map((ev) => ev._id);
    const slotFilter: Record<string, unknown> = { eventId: { $in: eventIds } };
    if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR && actor.facultyObjectId) {
      slotFilter.facultyId = actor.facultyObjectId;
    }

    const allSlots =
      eventIds.length > 0
        ? await SubmissionModel.find(slotFilter)
            .select('eventId status')
            .lean<Array<{ eventId: Types.ObjectId; status: string }>>()
        : [];

    const slotsByEvent = new Map<string, Array<{ status: string }>>();
    for (const slot of allSlots) {
      const key = slot.eventId.toHexString();
      const list = slotsByEvent.get(key) ?? [];
      list.push(slot);
      slotsByEvent.set(key, list);
    }

    const now = new Date();
    const items = events.map((ev) => {
      const slots = slotsByEvent.get(ev._id.toHexString()) ?? [];
      const progress = computeEventProgress(slots, ev.dueDate, ev.isClosed, now);
      return mapEventToDto(ev, progress);
    });

    return {
      items,
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async getEventById(
    actor: AuthenticatedActor,
    eventId: string,
  ): Promise<EventDetailDto> {
    const event = await requirePopulatedEventById(eventId);

    if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR && !event.isVisibleToUnits) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحدث المطلوب غير موجود.',
      });
    }

    const slots = await loadScopedEventSlots(event._id, actor);
    if (actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR && slots.length === 0) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'ليس لديك صلاحية للوصول إلى هذا الحدث لعدم استهداف كليتك أو برامجها.',
      });
    }

    return mapEventDetailToDto(event, slots);
  }

  static async createEvent(
    actor: AuthenticatedActor,
    input: CreateEventInput,
    req: Request,
  ): Promise<EventDetailDto> {
    const resolvedTargets = await resolveTargetsForScope(
      input.scope,
      input.targetFacultyId,
      input.targetProgramId,
    );

    const publishNow = input.isVisibleToUnits === true;
    const createdEvent = await EventModel.create({
      titleAr: input.titleAr,
      documentCategoryAr: input.documentCategoryAr,
      descriptionAr: input.descriptionAr,
      dueDate: input.dueDate,
      priority: input.priority,
      scope: input.scope,
      targetFacultyId: resolvedTargets.targetFacultyId,
      targetProgramId: resolvedTargets.targetProgramId,
      allowedFormats: input.allowedFormats,
      maxFileSizeMb: input.maxFileSizeMb,
      isVisibleToUnits: publishNow,
      hasBeenPublished: publishNow,
      firstPublishedAt: publishNow ? new Date() : null,
      isClosed: false,
      closedAt: null,
      closedById: null,
      standardRef: input.standardRef ?? null,
      createdById: actor.objectId,
    });

    try {
      await upsertMissingSubmissionSlots(createdEvent._id, resolvedTargets.slots);
    } catch (err) {
      await EventModel.deleteOne({ _id: createdEvent._id });
      throw err;
    }

    const detail = await EventsService.getEventById(
      actor,
      createdEvent._id.toHexString(),
    );

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'EVENT_CREATED',
      summaryAr: `تم إنشاء حدث رفع الوثيقة «${createdEvent.titleAr}» وتوليد ${detail.progress.totalSlots} تسليم مستهدف.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: detail.id,
      facultyId: resolvedTargets.targetFacultyId,
      afterState: detail as unknown as Record<string, unknown>,
      req,
    });

    const audience = await loadEventAudienceIds(createdEvent._id);
    if (publishNow) {
      await NotificationsService.notifyEventPublished({
        eventId: createdEvent._id,
        titleAr: createdEvent.titleAr,
        targetedFacultyIds: audience.targetedFacultyObjectIds,
        isVisibleToUnits: true,
      });
    }

    emitEventRealtimeUpdates({
      eventId: detail.id,
      isVisibleToUnits: detail.isVisibleToUnits,
      isClosed: detail.isClosed,
      updatedAt: detail.updatedAt,
      targetedFacultyIds: audience.targetedFacultyIds,
      assignedReviewerIds: audience.assignedReviewerIds,
    });

    return detail;
  }

  static async updateEvent(
    actor: AuthenticatedActor,
    eventId: string,
    input: UpdateEventInput,
    req: Request,
  ): Promise<EventDetailDto> {
    const event = await EventModel.findById(eventId);
    if (!event) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحدث المطلوب غير موجود.',
      });
    }

    const beforeDetail = await EventsService.getEventById(actor, eventId);
    const shouldResyncDraftTargets = assertMutableScopeIfPublished(event, input);

    if (shouldResyncDraftTargets) {
      const nextScope = input.scope ?? (event.scope as EventScope);
      const scopeWasReplaced = input.scope !== undefined && input.scope !== event.scope;
      const nextFacultyId = scopeWasReplaced
        ? (input.targetFacultyId ?? null)
        : nextScope === EVENT_SCOPES.SINGLE_PROGRAM && input.targetFacultyId === undefined
          ? null
          : input.targetFacultyId !== undefined
            ? input.targetFacultyId
            : (event.targetFacultyId?.toHexString() ?? null);
      const nextProgramId = scopeWasReplaced
        ? (input.targetProgramId ?? null)
        : input.targetProgramId !== undefined
          ? input.targetProgramId
          : (event.targetProgramId?.toHexString() ?? null);

      const resolved = await resolveTargetsForScope(
        nextScope,
        nextFacultyId,
        nextProgramId,
      );
      event.scope = nextScope;
      event.targetFacultyId = resolved.targetFacultyId;
      event.targetProgramId = resolved.targetProgramId;

      await pruneUnsubmittedDraftSlots(event._id, resolved.slots);
      await upsertMissingSubmissionSlots(event._id, resolved.slots);
    }

    if (input.titleAr !== undefined) event.titleAr = input.titleAr;
    if (input.documentCategoryAr !== undefined) {
      event.documentCategoryAr = input.documentCategoryAr;
    }
    if (input.descriptionAr !== undefined) event.descriptionAr = input.descriptionAr;
    if (input.dueDate !== undefined) event.dueDate = input.dueDate;
    if (input.priority !== undefined) event.priority = input.priority;
    if (input.allowedFormats !== undefined) event.allowedFormats = input.allowedFormats;
    if (input.maxFileSizeMb !== undefined) event.maxFileSizeMb = input.maxFileSizeMb;
    if (input.standardRef !== undefined) {
      event.set('standardRef', input.standardRef);
    }

    await event.save();
    const afterDetail = await EventsService.getEventById(actor, eventId);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'EVENT_UPDATED',
      summaryAr: `تم تحديث بيانات حدث رفع الوثيقة «${event.titleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: afterDetail.id,
      facultyId: event.targetFacultyId ?? null,
      beforeState: beforeDetail as unknown as Record<string, unknown>,
      afterState: afterDetail as unknown as Record<string, unknown>,
      req,
    });

    const audience = await loadEventAudienceIds(event._id);
    emitEventRealtimeUpdates({
      eventId: afterDetail.id,
      isVisibleToUnits: afterDetail.isVisibleToUnits,
      isClosed: afterDetail.isClosed,
      updatedAt: afterDetail.updatedAt,
      targetedFacultyIds: audience.targetedFacultyIds,
      assignedReviewerIds: audience.assignedReviewerIds,
    });

    return afterDetail;
  }

  static async updateEventVisibility(
    actor: AuthenticatedActor,
    eventId: string,
    input: UpdateEventVisibilityInput,
    req: Request,
  ): Promise<EventDto> {
    const event = await EventModel.findById(eventId);
    if (!event) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحدث المطلوب غير موجود.',
      });
    }

    const slots = await SubmissionModel.find({ eventId: event._id })
      .select('status')
      .lean<Array<{ status: string }>>();
    const beforeProgress = computeEventProgress(
      slots,
      event.dueDate,
      event.isClosed,
    );
    const beforePopulated = await requirePopulatedEventById(event._id);
    const beforeDto = mapEventToDto(beforePopulated, beforeProgress);
    const wasVisible = event.isVisibleToUnits;

    event.isVisibleToUnits = input.isVisibleToUnits;
    if (input.isVisibleToUnits && !event.hasBeenPublished) {
      event.hasBeenPublished = true;
      event.firstPublishedAt = new Date();
    }

    await event.save();
    const afterPopulated = await requirePopulatedEventById(event._id);
    const afterDto = mapEventToDto(afterPopulated, beforeProgress);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'EVENT_VISIBILITY_CHANGED',
      summaryAr: input.isVisibleToUnits
        ? `تم إظهار الحدث «${event.titleAr}» لوحدات الجودة.`
        : `تم إخفاء الحدث «${event.titleAr}» عن وحدات الجودة.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: afterDto.id,
      facultyId: event.targetFacultyId ?? null,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: afterDto as unknown as Record<string, unknown>,
      req,
    });

    const audience = await loadEventAudienceIds(event._id);
    if (!wasVisible && input.isVisibleToUnits) {
      await NotificationsService.notifyEventPublished({
        eventId: event._id,
        titleAr: event.titleAr,
        targetedFacultyIds: audience.targetedFacultyObjectIds,
        isVisibleToUnits: true,
      });
    }

    emitEventRealtimeUpdates({
      eventId: afterDto.id,
      isVisibleToUnits: afterDto.isVisibleToUnits,
      isClosed: afterDto.isClosed,
      updatedAt: afterDto.updatedAt,
      targetedFacultyIds: audience.targetedFacultyIds,
      assignedReviewerIds: audience.assignedReviewerIds,
      visibilityTransitionedToHidden: wasVisible && !input.isVisibleToUnits,
    });

    return afterDto;
  }

  static async syncTargets(
    actor: AuthenticatedActor,
    eventId: string,
    req: Request,
  ): Promise<SyncTargetsResultDto> {
    const event = await EventModel.findById(eventId);
    if (!event) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحدث المطلوب غير موجود.',
      });
    }
    if (event.isClosed) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'لا يمكن تحديث الجهات المستهدفة لحدث مغلق.',
      });
    }
    if (
      event.scope !== EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES &&
      event.scope !== EVENT_SCOPES.ALL_PROGRAMS
    ) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr:
          'تحديث الجهات المستهدفة متاح فقط لأحداث مستوى الجامعة أو جميع البرامج.',
      });
    }

    const existingFacultyIds = await SubmissionModel.distinct('facultyId', {
      eventId: event._id,
    });
    const existingFacultySet = new Set(
      existingFacultyIds.map((id) => id.toHexString()),
    );

    const desiredSlots =
      event.scope === EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES
        ? await resolveActiveUniversityFacultySlots()
        : await resolveActiveAllProgramSlots();

    const addedCount = await upsertMissingSubmissionSlots(
      event._id,
      desiredSlots,
    );
    const detail = await EventsService.getEventById(actor, eventId);

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'EVENT_TARGETS_SYNCED',
      summaryAr: `تم تحديث الجهات المستهدفة للحدث «${event.titleAr}» وإضافة ${addedCount} تسليم جديد.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: detail.id,
      facultyId: null,
      afterState: {
        addedCount,
        totalSlots: detail.progress.totalSlots,
      },
      req,
    });

    if (addedCount > 0) {
      const newlyAddedFacultyMap = new Map<string, Types.ObjectId>();
      for (const slot of desiredSlots) {
        const key = slot.facultyId.toHexString();
        if (!existingFacultySet.has(key)) {
          newlyAddedFacultyMap.set(key, slot.facultyId);
        }
      }
      const audience = await loadEventAudienceIds(event._id);
      if (event.isVisibleToUnits && newlyAddedFacultyMap.size > 0) {
        await NotificationsService.notifyEventPublished({
          eventId: event._id,
          titleAr: event.titleAr,
          targetedFacultyIds: [...newlyAddedFacultyMap.values()],
          isVisibleToUnits: true,
        });
      }
      emitEventRealtimeUpdates({
        eventId: detail.id,
        isVisibleToUnits: detail.isVisibleToUnits,
        isClosed: detail.isClosed,
        updatedAt: detail.updatedAt,
        targetedFacultyIds: audience.targetedFacultyIds,
        assignedReviewerIds: audience.assignedReviewerIds,
      });
    }

    return { addedCount, event: detail };
  }

  static async updateEventClosure(
    actor: AuthenticatedActor,
    eventId: string,
    input: UpdateEventClosureInput,
    req: Request,
  ): Promise<EventDto> {
    const event = await EventModel.findById(eventId);
    if (!event) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الحدث المطلوب غير موجود.',
      });
    }

    const slots = await SubmissionModel.find({ eventId: event._id })
      .select('status')
      .lean<Array<{ status: string }>>();
    const beforePopulated = await requirePopulatedEventById(event._id);
    const beforeDto = mapEventToDto(
      beforePopulated,
      computeEventProgress(slots, event.dueDate, event.isClosed),
    );

    if (input.isClosed) {
      event.isClosed = true;
      event.closedAt = new Date();
      event.closedById = actor.objectId;
    } else {
      event.isClosed = false;
      event.closedAt = null;
      event.closedById = null;
    }

    await event.save();
    const afterPopulated = await requirePopulatedEventById(event._id);
    const afterDto = mapEventToDto(
      afterPopulated,
      computeEventProgress(slots, event.dueDate, event.isClosed),
    );

    const reasonSuffix = input.reasonAr ? ` — السبب: ${input.reasonAr}` : '';
    await AuditService.record({
      actor: toAuditActor(actor),
      action: input.isClosed ? 'EVENT_CLOSED' : 'EVENT_REOPENED',
      summaryAr: input.isClosed
        ? `تم إغلاق الحدث «${event.titleAr}» يدوياً${reasonSuffix}.`
        : `تم إعادة فتح الحدث «${event.titleAr}»${reasonSuffix}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: afterDto.id,
      facultyId: event.targetFacultyId ?? null,
      beforeState: beforeDto as unknown as Record<string, unknown>,
      afterState: {
        ...(afterDto as unknown as Record<string, unknown>),
        reasonAr: input.reasonAr ?? null,
      },
      req,
    });

    const audience = await loadEventAudienceIds(event._id);
    await NotificationsService.notifyEventClosureChanged({
      eventId: event._id,
      titleAr: event.titleAr,
      isClosed: event.isClosed,
      isVisibleToUnits: event.isVisibleToUnits,
      targetedFacultyIds: audience.targetedFacultyObjectIds,
      assignedReviewerIds: audience.assignedReviewerObjectIds,
    });

    emitEventRealtimeUpdates({
      eventId: afterDto.id,
      isVisibleToUnits: afterDto.isVisibleToUnits,
      isClosed: afterDto.isClosed,
      updatedAt: afterDto.updatedAt,
      targetedFacultyIds: audience.targetedFacultyIds,
      assignedReviewerIds: audience.assignedReviewerIds,
    });

    return afterDto;
  }

  static async syncNeverPublishedDraftEvents(): Promise<void> {
    if (mongoose.connection.readyState !== 1) {
      return;
    }

    const draftEvents = await EventModel.find({
      hasBeenPublished: false,
      isVisibleToUnits: false,
      isClosed: false,
      scope: {
        $in: [EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES, EVENT_SCOPES.ALL_PROGRAMS],
      },
    })
      .select('_id scope')
      .lean<Array<{ _id: Types.ObjectId; scope: EventScope }>>();

    if (draftEvents.length === 0) {
      return;
    }

    const [facultySlots, programSlots] = await Promise.all([
      resolveActiveUniversityFacultySlots(),
      resolveActiveAllProgramSlots(),
    ]);

    for (const draft of draftEvents) {
      const desiredSlots =
        draft.scope === EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES
          ? facultySlots
          : programSlots;

      await pruneUnsubmittedDraftSlots(draft._id, desiredSlots);
      await upsertMissingSubmissionSlots(draft._id, desiredSlots);
    }
  }
}
