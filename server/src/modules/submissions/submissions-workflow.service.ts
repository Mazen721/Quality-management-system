import type { Request } from 'express';
import mongoose from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_NOTE_TYPES,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  USER_ROLES,
  validateReviewerAssignmentEligibility,
  validateStatusTransition,
  type AssignReviewerInput,
  type SubmissionDetailDto,
  type SubmissionDto,
  type SubmissionListQuery,
  type SubmissionNoteType,
  type SubmissionStatus,
  type TransitionSubmissionStatusInput,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { buildScopeFilter } from '../../middlewares/rbac.middleware.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { escapeRegex } from '../../utils/regex.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { EventModel } from '../events/event.model.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { ProgramModel } from '../hierarchy/program.model.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SubmissionNoteModel } from '../notes/submission-note.model.js';
import { UserModel } from '../users/user.model.js';
import { DocumentVersionModel } from './document-version.model.js';
import {
  buildSubmissionDetailDto,
  emitSubmissionRealtimeUpdates,
  loadAuthorizedSubmission,
  mapErrorCodeToStatus,
  mapSubmissionToDto,
  toSubmissionActor,
  toSubmissionSnapshot,
  type PopulatedNoteInput,
  type PopulatedSubmissionInput,
  type PopulatedVersionInput,
} from './submission.mapper.js';
import { SubmissionModel, type SubmissionRaw } from './submission.model.js';

const COMPLETED_REVIEW_STATUSES: readonly SubmissionStatus[] = [
  SUBMISSION_STATUSES.REVIEWED,
  SUBMISSION_STATUSES.NEEDS_MODIFICATION,
  SUBMISSION_STATUSES.REJECTED,
  SUBMISSION_STATUSES.CANCELLED,
  SUBMISSION_STATUSES.FINALLY_APPROVED,
];

const TERMINAL_NO_OVERDUE_STATUSES: readonly SubmissionStatus[] = [
  SUBMISSION_STATUSES.FINALLY_APPROVED,
  SUBMISSION_STATUSES.CANCELLED,
];

function resolveTransitionHeadline(params: {
  actorRole: string;
  toStatus: SubmissionStatus;
  isRecovery: boolean;
}): { noteType: SubmissionNoteType; eventSummaryAr: string } {
  const { actorRole, toStatus, isRecovery } = params;

  if (isRecovery) {
    return {
      noteType: SUBMISSION_NOTE_TYPES.ADMIN_RECOVERY,
      eventSummaryAr:
        toStatus === SUBMISSION_STATUSES.NEEDS_MODIFICATION
          ? 'استعادة التسليم من الاعتماد النهائي للتعديل'
          : `استعادة التسليم من الإلغاء إلى «${SUBMISSION_STATUS_LABELS_AR[toStatus]}»`,
    };
  }

  if (actorRole === USER_ROLES.REVIEWER) {
    const reviewerHeadlines: Partial<Record<SubmissionStatus, string>> = {
      [SUBMISSION_STATUSES.REVIEWED]: 'اعتماد المراجعة الفنية للوثيقة',
      [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: 'إعادة الوثيقة للتعديل من المراجع',
      [SUBMISSION_STATUSES.REJECTED]: 'رفض الوثيقة من المراجع',
      [SUBMISSION_STATUSES.CANCELLED]: 'إلغاء التسليم من المراجع',
    };
    return {
      noteType: SUBMISSION_NOTE_TYPES.REVIEW_DECISION,
      eventSummaryAr:
        reviewerHeadlines[toStatus] ??
        `تحديث حالة التسليم إلى «${SUBMISSION_STATUS_LABELS_AR[toStatus]}»`,
    };
  }

  const centerHeadlines: Partial<Record<SubmissionStatus, string>> = {
    [SUBMISSION_STATUSES.FINALLY_APPROVED]: 'اعتماد الوثيقة نهائياً',
    [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: 'إعادة الوثيقة للتعديل من إدارة المركز',
    [SUBMISSION_STATUSES.REJECTED]: 'رفض الوثيقة من إدارة المركز',
    [SUBMISSION_STATUSES.CANCELLED]: 'إلغاء التسليم من إدارة المركز',
  };
  return {
    noteType: SUBMISSION_NOTE_TYPES.CENTER_DECISION,
    eventSummaryAr:
      centerHeadlines[toStatus] ??
      `تحديث حالة التسليم إلى «${SUBMISSION_STATUS_LABELS_AR[toStatus]}»`,
  };
}

function buildStatusUpdateSet(params: {
  actor: AuthenticatedActor;
  submission: SubmissionRaw;
  toStatus: SubmissionStatus;
  isRecovery: boolean;
}): Record<string, unknown> {
  const { actor, submission, toStatus, isRecovery } = params;
  const now = new Date();
  const updateSet: Record<string, unknown> = {
    status: toStatus,
    requiresReviewerReassignment: false,
  };

  if (toStatus === SUBMISSION_STATUSES.REVIEWED) {
    updateSet.reviewedVersionNumber = submission.currentVersionNumber;
    updateSet.reviewedByReviewerId = actor.objectId;
    updateSet.reviewedAt = now;
  } else if (toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED) {
    updateSet.finallyApprovedById = actor.objectId;
    updateSet.finallyApprovedAt = now;
  } else if (
    isRecovery &&
    submission.status === SUBMISSION_STATUSES.FINALLY_APPROVED
  ) {
    updateSet.finallyApprovedById = null;
    updateSet.finallyApprovedAt = null;
    updateSet.reviewedVersionNumber = null;
    updateSet.reviewedByReviewerId = null;
    updateSet.reviewedAt = null;
  } else if (
    toStatus === SUBMISSION_STATUSES.NEEDS_MODIFICATION ||
    toStatus === SUBMISSION_STATUSES.REJECTED
  ) {
    updateSet.reviewedVersionNumber = null;
    updateSet.reviewedByReviewerId = null;
    updateSet.reviewedAt = null;
  }

  return updateSet;
}

async function buildEventFilterClause(
  actor: AuthenticatedActor,
  query: SubmissionListQuery,
): Promise<Record<string, unknown> | null> {
  if (!query.eventId && !query.priority) {
    return null;
  }
  const eventQuery: Record<string, unknown> = {};
  if (actor.role !== USER_ROLES.CENTER_ADMIN) {
    eventQuery.isVisibleToUnits = true;
  }
  if (query.eventId) {
    eventQuery._id = new mongoose.Types.ObjectId(query.eventId);
  }
  if (query.priority) {
    eventQuery.priority = query.priority;
  }
  const matchedEvents = await EventModel.find(eventQuery, { _id: 1 }).lean();
  return { eventId: { $in: matchedEvents.map((ev) => ev._id) } };
}

async function buildOverdueClause(
  actor: AuthenticatedActor,
  isOverdue: boolean | undefined,
): Promise<Record<string, unknown> | null> {
  if (isOverdue === undefined) {
    return null;
  }
  const overdueQuery: Record<string, unknown> = {
    isClosed: false,
    dueDate: { $lt: new Date() },
  };
  if (actor.role !== USER_ROLES.CENTER_ADMIN) {
    overdueQuery.isVisibleToUnits = true;
  }
  const overdueEvents = await EventModel.find(overdueQuery, { _id: 1 }).lean();
  const overdueIds = overdueEvents.map((ev) => ev._id);

  if (isOverdue) {
    return {
      eventId: { $in: overdueIds },
      status: { $nin: TERMINAL_NO_OVERDUE_STATUSES },
    };
  }
  return {
    $or: [
      { status: { $in: TERMINAL_NO_OVERDUE_STATUSES } },
      { eventId: { $nin: overdueIds } },
    ],
  };
}

async function buildSearchClause(
  actor: AuthenticatedActor,
  search: string | undefined,
): Promise<Record<string, unknown> | null> {
  if (!search) {
    return null;
  }
  const pattern = new RegExp(escapeRegex(search), 'i');
  const [matchedEvents, matchedFaculties, matchedPrograms] = await Promise.all([
    EventModel.find(
      {
        ...(actor.role !== USER_ROLES.CENTER_ADMIN
          ? { isVisibleToUnits: true }
          : {}),
        $or: [{ titleAr: pattern }, { documentCategoryAr: pattern }],
      },
      { _id: 1 },
    ).lean(),
    FacultyModel.find(
      { $or: [{ nameAr: pattern }, { code: pattern }] },
      { _id: 1 },
    ).lean(),
    ProgramModel.find(
      { $or: [{ nameAr: pattern }, { code: pattern }] },
      { _id: 1 },
    ).lean(),
  ]);

  return {
    $or: [
      { eventId: { $in: matchedEvents.map((ev) => ev._id) } },
      { facultyId: { $in: matchedFaculties.map((fac) => fac._id) } },
      { programId: { $in: matchedPrograms.map((prog) => prog._id) } },
    ],
  };
}

async function buildSubmissionListFilter(
  actor: AuthenticatedActor,
  query: SubmissionListQuery,
): Promise<Record<string, unknown>> {
  const scopeFilter = await buildScopeFilter(actor, 'SUBMISSION');
  const clauses: Record<string, unknown>[] = [scopeFilter];

  if (query.facultyId) {
    if (
      actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
      query.facultyId !== actor.facultyId
    ) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'ليس لديك صلاحية استعراض تسليمات كلية أخرى.',
      });
    }
    clauses.push({ facultyId: new mongoose.Types.ObjectId(query.facultyId) });
  }

  if (query.programId) {
    clauses.push({ programId: new mongoose.Types.ObjectId(query.programId) });
  }
  if (query.targetType) {
    clauses.push({ targetType: query.targetType });
  }
  if (query.statuses && query.statuses.length > 0) {
    clauses.push({ status: { $in: query.statuses } });
  } else if (query.status) {
    clauses.push({ status: query.status });
  } else if (query.reviewBucket === 'pending') {
    clauses.push({ status: SUBMISSION_STATUSES.UNDER_REVIEW });
  } else if (query.reviewBucket === 'completed') {
    clauses.push({ status: { $in: COMPLETED_REVIEW_STATUSES } });
  }
  if (query.requiresReviewerReassignment !== undefined) {
    clauses.push({
      requiresReviewerReassignment: query.requiresReviewerReassignment,
    });
  }

  const asyncClauses = await Promise.all([
    buildEventFilterClause(actor, query),
    buildOverdueClause(actor, query.isOverdue),
    buildSearchClause(actor, query.search),
  ]);
  for (const clause of asyncClauses) {
    if (clause) clauses.push(clause);
  }

  return clauses.length === 1 ? clauses[0] : { $and: clauses };
}

export class SubmissionsWorkflowService {
  static async listSubmissions(
    actor: AuthenticatedActor,
    query: SubmissionListQuery,
  ): Promise<{ items: SubmissionDto[]; meta: PaginationMeta }> {
    if (actor.role === USER_ROLES.SYSTEM_ADMIN) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
        messageAr: 'مسؤول النظام لا يملك صلاحية الوصول إلى قائمة التسليمات.',
      });
    }

    const filter = await buildSubmissionListFilter(actor, query);
    const skip = (query.page - 1) * query.limit;

    const [docs, total] = await Promise.all([
      SubmissionModel.find(filter)
        .populate('eventId')
        .populate('facultyId', 'nameAr code')
        .populate('programId', 'nameAr code')
        .populate('assignedReviewerId', 'fullNameAr email role jobTitleAr isActive')
        .populate('previousReviewerId', 'fullNameAr email role jobTitleAr isActive')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<PopulatedSubmissionInput[]>(),
      SubmissionModel.countDocuments(filter),
    ]);

    const now = new Date();
    return {
      items: docs.map((doc) => mapSubmissionToDto(doc, now)),
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async getSubmissionDetail(
    actor: AuthenticatedActor,
    submissionId: string,
  ): Promise<SubmissionDetailDto> {
    await loadAuthorizedSubmission(actor, submissionId);

    const [submissionDoc, versions, notes] = await Promise.all([
      SubmissionModel.findById(submissionId)
        .populate('eventId')
        .populate('facultyId', 'nameAr code')
        .populate('programId', 'nameAr code')
        .populate('assignedReviewerId', 'fullNameAr email role jobTitleAr isActive')
        .populate('previousReviewerId', 'fullNameAr email role jobTitleAr isActive')
        .lean<PopulatedSubmissionInput | null>(),
      DocumentVersionModel.find({ submissionId })
        .populate('uploadedById', 'fullNameAr email role jobTitleAr isActive')
        .sort({ versionNumber: -1 })
        .lean<PopulatedVersionInput[]>(),
      SubmissionNoteModel.find({ submissionId })
        .populate('authorId', 'fullNameAr email role jobTitleAr isActive')
        .sort({ createdAt: 1 })
        .lean<PopulatedNoteInput[]>(),
    ]);

    if (!submissionDoc) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'التسليم المطلوب غير موجود.',
      });
    }

    return buildSubmissionDetailDto({
      actor,
      submissionDoc,
      versions,
      notes,
    });
  }

  static async assignReviewer(
    actor: AuthenticatedActor,
    submissionId: string,
    input: AssignReviewerInput,
    req: Request,
  ): Promise<SubmissionDetailDto> {
    const { submission, event } = await loadAuthorizedSubmission(
      actor,
      submissionId,
    );

    const eligibility = validateReviewerAssignmentEligibility({
      actor: toSubmissionActor(actor),
      submission: toSubmissionSnapshot(submission, event),
    });

    if (!eligibility.valid) {
      throw new AppError({
        statusCode: mapErrorCodeToStatus(eligibility.errorCode),
        code: eligibility.errorCode,
        messageAr: eligibility.messageAr,
      });
    }

    const reviewer = await UserModel.findOne({
      _id: input.reviewerId,
      role: USER_ROLES.REVIEWER,
      isActive: true,
    }).lean();

    if (!reviewer) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'المراجع المختار غير موجود أو غير نشط حالياً.',
        fieldErrors: {
          reviewerId: ['المراجع المختار غير موجود أو غير نشط حالياً.'],
        },
      });
    }

    const updated = await SubmissionModel.findOneAndUpdate(
      {
        _id: submission._id,
        status: submission.status,
        __v: submission.__v,
      },
      {
        $set: {
          status: SUBMISSION_STATUSES.UNDER_REVIEW,
          assignedReviewerId: reviewer._id,
          previousReviewerId: reviewer._id,
          requiresReviewerReassignment: false,
        },
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).lean<SubmissionRaw | null>();

    if (!updated) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'تغيرت حالة التسليم للتو من مستخدم آخر، يرجى تحديث الصفحة.',
      });
    }

    const trimmedNote = input.noteAr?.trim() || null;
    await SubmissionNoteModel.create({
      submissionId: submission._id,
      eventId: event._id,
      facultyId: submission.facultyId,
      noteType: SUBMISSION_NOTE_TYPES.REVIEWER_ASSIGNMENT,
      eventSummaryAr: `توجيه التسليم إلى المراجع: ${reviewer.fullNameAr}`,
      authorId: actor.objectId,
      authorRole: actor.role,
      authorJobTitleAr: actor.jobTitleAr,
      contentAr: trimmedNote,
      linkedVersionNumber:
        updated.currentVersionNumber > 0 ? updated.currentVersionNumber : null,
      fromStatus: submission.status,
      toStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    });

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'SUBMISSION_REVIEWER_ASSIGNED',
      summaryAr: `تم إسناد التسليم (${event.titleAr}) إلى المراجع ${reviewer.fullNameAr}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submission._id.toHexString(),
      facultyId: submission.facultyId,
      beforeState: {
        status: submission.status,
        assignedReviewerId: submission.assignedReviewerId?.toHexString() ?? null,
        requiresReviewerReassignment: submission.requiresReviewerReassignment,
      },
      afterState: {
        status: updated.status,
        assignedReviewerId: reviewer._id.toHexString(),
        requiresReviewerReassignment: false,
      },
      req,
    });

    // Notification dispatch is a side effect: the assignment itself is
    // already committed (update + note + audit above), so a slow or failing
    // notification chain must never delay or fail this response — otherwise
    // a committed assignment looks unsuccessful and invites retry loops.
    void NotificationsService.notifyReviewerAssigned({
      submissionId: submission._id,
      eventId: event._id,
      eventTitleAr: event.titleAr,
      reviewerId: reviewer._id,
      facultyId: submission.facultyId,
      isVisibleToUnits: event.isVisibleToUnits,
    }).catch((err: unknown) => {
      console.error('[notifications] reviewer-assigned dispatch failed', err);
    });

    emitSubmissionRealtimeUpdates({
      submission: updated,
      isVisibleToUnits: event.isVisibleToUnits,
      includeDashboardInvalidation: true,
    });

    return this.getSubmissionDetail(actor, submissionId);
  }

  static async transitionStatus(
    actor: AuthenticatedActor,
    submissionId: string,
    input: TransitionSubmissionStatusInput,
    req: Request,
  ): Promise<SubmissionDetailDto> {
    const { submission, event } = await loadAuthorizedSubmission(
      actor,
      submissionId,
    );

    if (
      input.expectedCurrentStatus &&
      input.expectedCurrentStatus !== submission.status
    ) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'تغيرت حالة التسليم للتو من مستخدم آخر، يرجى تحديث الصفحة.',
      });
    }

    const validation = validateStatusTransition({
      actor: toSubmissionActor(actor),
      submission: toSubmissionSnapshot(submission, event),
      toStatus: input.toStatus,
      noteAr: input.noteAr,
    });

    if (!validation.valid) {
      throw new AppError({
        statusCode: mapErrorCodeToStatus(validation.errorCode),
        code: validation.errorCode,
        messageAr: validation.messageAr,
        fieldErrors:
          validation.errorCode === API_ERROR_CODES.VALIDATION_ERROR
            ? { noteAr: [validation.messageAr] }
            : undefined,
      });
    }

    const updateSet = buildStatusUpdateSet({
      actor,
      submission,
      toStatus: input.toStatus,
      isRecovery: validation.isRecovery,
    });

    const updated = await SubmissionModel.findOneAndUpdate(
      {
        _id: submission._id,
        status: submission.status,
        __v: submission.__v,
      },
      {
        $set: updateSet,
        $inc: { __v: 1 },
      },
      { returnDocument: 'after' },
    ).lean<SubmissionRaw | null>();

    if (!updated) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'تغيرت حالة التسليم للتو من مستخدم آخر، يرجى تحديث الصفحة.',
      });
    }

    const { noteType, eventSummaryAr } = resolveTransitionHeadline({
      actorRole: actor.role,
      toStatus: input.toStatus,
      isRecovery: validation.isRecovery,
    });

    const trimmedNote = input.noteAr?.trim() || null;
    await SubmissionNoteModel.create({
      submissionId: submission._id,
      eventId: event._id,
      facultyId: submission.facultyId,
      noteType,
      eventSummaryAr,
      authorId: actor.objectId,
      authorRole: actor.role,
      authorJobTitleAr: actor.jobTitleAr,
      contentAr: trimmedNote,
      linkedVersionNumber:
        submission.currentVersionNumber > 0
          ? submission.currentVersionNumber
          : null,
      fromStatus: submission.status,
      toStatus: input.toStatus,
    });

    await AuditService.record({
      actor: toAuditActor(actor),
      action:
        input.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED
          ? 'SUBMISSION_FINALLY_APPROVED'
          : 'SUBMISSION_STATUS_CHANGED',
      summaryAr: `${eventSummaryAr} — (${event.titleAr}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submission._id.toHexString(),
      facultyId: submission.facultyId,
      beforeState: {
        status: submission.status,
        currentVersionNumber: submission.currentVersionNumber,
      },
      afterState: {
        status: updated.status,
        currentVersionNumber: updated.currentVersionNumber,
        noteAr: trimmedNote,
      },
      req,
    });

    // Same rule as reviewer assignment: the transition is already committed
    // (update + note + audit), so notification dispatch runs unawaited and
    // can never delay or fail the response.
    if (input.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED) {
      void NotificationsService.notifyFinalApproved({
        submissionId: submission._id,
        eventId: event._id,
        eventTitleAr: event.titleAr,
        facultyId: submission.facultyId,
        reviewerId:
          updated.reviewedByReviewerId ?? updated.assignedReviewerId ?? null,
        isVisibleToUnits: event.isVisibleToUnits,
      }).catch((err: unknown) => {
        console.error('[notifications] final-approved dispatch failed', err);
      });
    } else {
      void NotificationsService.notifyStatusChanged({
        submissionId: submission._id,
        eventId: event._id,
        eventTitleAr: event.titleAr,
        facultyId: submission.facultyId,
        toStatus: input.toStatus,
        isVisibleToUnits: event.isVisibleToUnits,
        actorId: actor.id,
      }).catch((err: unknown) => {
        console.error('[notifications] status-changed dispatch failed', err);
      });
    }

    emitSubmissionRealtimeUpdates({
      submission: updated,
      isVisibleToUnits: event.isVisibleToUnits,
      includeDashboardInvalidation: true,
    });

    return this.getSubmissionDetail(actor, submissionId);
  }
}
