import type { Types } from 'mongoose';
import {
  API_ERROR_CODES,
  USER_ROLES,
  getAllowedStatusActionsForActor,
  validateReviewerAssignmentEligibility,
  validateUploadEligibility,
  type AllowedFileFormat,
  type ApiErrorCode,
  type DocumentVersionDto,
  type EventPriority,
  type EventScope,
  type SubmissionActorContext,
  type SubmissionDetailDto,
  type SubmissionDto,
  type SubmissionNoteDto,
  type SubmissionNoteType,
  type SubmissionReviewerSummaryDto,
  type SubmissionStateSnapshot,
  type SubmissionStatus,
  type SubmissionTargetType,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { SocketProvider } from '../../providers/socket/socket.provider.js';
import { AppError } from '../../utils/app-error.js';
import { isSubmissionOverdue } from '../events/event.mapper.js';
import { EventModel, type EventRaw } from '../events/event.model.js';
import type { SubmissionNoteRaw } from '../notes/submission-note.model.js';
import type { DocumentVersionRaw } from './document-version.model.js';
import { SubmissionModel, type SubmissionRaw } from './submission.model.js';

export interface PopulatedSubmissionFaculty {
  _id: Types.ObjectId;
  nameAr: string;
  code: string;
}

export interface PopulatedSubmissionProgram {
  _id: Types.ObjectId;
  nameAr: string;
  code: string;
}

export interface PopulatedSubmissionUser {
  _id: Types.ObjectId;
  fullNameAr: string;
  email: string;
  role: string;
  jobTitleAr: string;
  isActive: boolean;
}

export type PopulatedSubmissionInput = Omit<
  SubmissionRaw,
  'eventId' | 'facultyId' | 'programId' | 'assignedReviewerId' | 'previousReviewerId'
> & {
  eventId: EventRaw | Types.ObjectId;
  facultyId: PopulatedSubmissionFaculty | Types.ObjectId;
  programId?: PopulatedSubmissionProgram | Types.ObjectId | null;
  assignedReviewerId?: PopulatedSubmissionUser | Types.ObjectId | null;
  previousReviewerId?: PopulatedSubmissionUser | Types.ObjectId | null;
};

export type PopulatedVersionInput = Omit<DocumentVersionRaw, 'uploadedById'> & {
  uploadedById: PopulatedSubmissionUser | Types.ObjectId;
};

export type PopulatedNoteInput = Omit<SubmissionNoteRaw, 'authorId'> & {
  authorId: PopulatedSubmissionUser | Types.ObjectId;
};

export function mapErrorCodeToStatus(code: ApiErrorCode): number {
  switch (code) {
    case API_ERROR_CODES.FORBIDDEN_ROLE:
    case API_ERROR_CODES.FORBIDDEN_SCOPE:
      return 403;
    case API_ERROR_CODES.RESOURCE_NOT_FOUND:
      return 404;
    case API_ERROR_CODES.STATE_CONFLICT:
      return 409;
    case API_ERROR_CODES.INVALID_STATE_TRANSITION:
      return 422;
    default:
      return 400;
  }
}

export function toSubmissionActor(
  actor: AuthenticatedActor,
): SubmissionActorContext {
  return {
    role: actor.role,
    userId: actor.id,
    facultyId: actor.facultyId,
  };
}

export function toSubmissionSnapshot(
  submission: SubmissionRaw,
  event: EventRaw,
): SubmissionStateSnapshot {
  return {
    status: submission.status as SubmissionStatus,
    facultyId: submission.facultyId.toHexString(),
    assignedReviewerId: submission.assignedReviewerId
      ? submission.assignedReviewerId.toHexString()
      : null,
    currentVersionNumber: submission.currentVersionNumber,
    reviewedVersionNumber: submission.reviewedVersionNumber ?? null,
    reviewedByReviewerId: submission.reviewedByReviewerId
      ? submission.reviewedByReviewerId.toHexString()
      : null,
    eventIsClosed: event.isClosed,
    eventIsVisibleToUnits: event.isVisibleToUnits,
  };
}

export async function loadAuthorizedSubmission(
  actor: AuthenticatedActor,
  submissionId: string,
): Promise<{ submission: SubmissionRaw; event: EventRaw }> {
  const submission = await SubmissionModel.findById(submissionId).lean<SubmissionRaw | null>();
  if (!submission) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'التسليم المطلوب غير موجود.',
    });
  }

  const event = await EventModel.findById(submission.eventId).lean<EventRaw | null>();
  if (!event) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الحدث المرتبط بالتسليم غير موجود.',
    });
  }

  if (actor.role !== USER_ROLES.CENTER_ADMIN && !event.isVisibleToUnits) {
    throw new AppError({
      statusCode: 404,
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      messageAr: 'الحدث المطلوب غير موجود أو غير متاح حالياً.',
    });
  }

  if (actor.role === USER_ROLES.SYSTEM_ADMIN) {
    throw new AppError({
      statusCode: 403,
      code: API_ERROR_CODES.FORBIDDEN_ROLE,
      messageAr: 'مسؤول النظام لا يملك صلاحية الوصول إلى إجراءات التسليمات.',
    });
  }

  if (
    actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
    actor.facultyId !== submission.facultyId.toHexString()
  ) {
    throw new AppError({
      statusCode: 403,
      code: API_ERROR_CODES.FORBIDDEN_SCOPE,
      messageAr: 'ليس لديك صلاحية الوصول إلى تسليمات خارج نطاق كليتك.',
    });
  }

  if (
    actor.role === USER_ROLES.REVIEWER &&
    submission.assignedReviewerId?.toHexString() !== actor.id
  ) {
    throw new AppError({
      statusCode: 403,
      code: API_ERROR_CODES.FORBIDDEN_SCOPE,
      messageAr: 'ليس لديك صلاحية الوصول إلى تسليم غير مسند إليك.',
    });
  }

  return { submission, event };
}

function mapReviewerSummary(
  value: PopulatedSubmissionUser | Types.ObjectId | null | undefined,
): { id: string | null; summary: SubmissionReviewerSummaryDto | null } {
  if (!value) {
    return { id: null, summary: null };
  }
  if (typeof value === 'object' && 'fullNameAr' in value) {
    const id = value._id.toHexString();
    return {
      id,
      summary: {
        id,
        fullNameAr: value.fullNameAr,
        email: value.email,
        isActive: value.isActive,
      },
    };
  }
  return { id: value.toHexString(), summary: null };
}

export function mapSubmissionToDto(
  doc: PopulatedSubmissionInput,
  now = new Date(),
): SubmissionDto {
  const event = doc.eventId as EventRaw;
  const faculty = doc.facultyId as PopulatedSubmissionFaculty;
  const program =
    doc.programId && typeof doc.programId === 'object' && 'nameAr' in doc.programId
      ? doc.programId
      : null;

  const assigned = mapReviewerSummary(doc.assignedReviewerId);
  const previous = mapReviewerSummary(doc.previousReviewerId);

  return {
    id: doc._id.toHexString(),
    eventId: event._id.toHexString(),
    event: {
      id: event._id.toHexString(),
      titleAr: event.titleAr,
      documentCategoryAr: event.documentCategoryAr,
      descriptionAr: event.descriptionAr,
      dueDate: event.dueDate.toISOString(),
      priority: event.priority as EventPriority,
      scope: event.scope as EventScope,
      allowedFormats: event.allowedFormats as AllowedFileFormat[],
      maxFileSizeMb: event.maxFileSizeMb,
      isVisibleToUnits: event.isVisibleToUnits,
      isClosed: event.isClosed,
    },
    targetType: doc.targetType as SubmissionTargetType,
    facultyId: faculty._id.toHexString(),
    facultyNameAr: faculty.nameAr,
    facultyCode: faculty.code,
    programId: program ? program._id.toHexString() : null,
    programNameAr: program ? program.nameAr : null,
    programCode: program ? program.code : null,
    status: doc.status as SubmissionStatus,
    isOverdue: isSubmissionOverdue(doc.status, event.dueDate, event.isClosed, now),
    currentVersionNumber: doc.currentVersionNumber,
    currentVersionId: doc.currentVersionId
      ? doc.currentVersionId.toHexString()
      : null,
    assignedReviewerId: assigned.id,
    assignedReviewer: assigned.summary,
    previousReviewerId: previous.id,
    previousReviewer: previous.summary,
    requiresReviewerReassignment: doc.requiresReviewerReassignment,
    reviewedVersionNumber: doc.reviewedVersionNumber ?? null,
    reviewedByReviewerId: doc.reviewedByReviewerId
      ? doc.reviewedByReviewerId.toHexString()
      : null,
    reviewedAt: doc.reviewedAt ? doc.reviewedAt.toISOString() : null,
    finallyApprovedById: doc.finallyApprovedById
      ? doc.finallyApprovedById.toHexString()
      : null,
    finallyApprovedAt: doc.finallyApprovedAt
      ? doc.finallyApprovedAt.toISOString()
      : null,
    lastUploadedAt: doc.lastUploadedAt ? doc.lastUploadedAt.toISOString() : null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function mapDocumentVersionToDto(
  doc: PopulatedVersionInput,
): DocumentVersionDto {
  const uploader =
    typeof doc.uploadedById === 'object' && 'fullNameAr' in doc.uploadedById
      ? doc.uploadedById
      : null;

  return {
    id: doc._id.toHexString(),
    submissionId: doc.submissionId.toHexString(),
    versionNumber: doc.versionNumber,
    originalFilename: doc.originalFilename,
    fileFormat: doc.fileFormat as AllowedFileFormat,
    mimeType: doc.mimeType,
    byteSize: doc.byteSize,
    sha256Checksum: doc.sha256Checksum,
    uploadNoteAr: doc.uploadNoteAr ?? null,
    uploadedBy: {
      id: uploader ? uploader._id.toHexString() : (doc.uploadedById as Types.ObjectId).toHexString(),
      fullNameAr: uploader?.fullNameAr ?? '',
      jobTitleAr: uploader?.jobTitleAr ?? '',
    },
    createdAt: doc.createdAt.toISOString(),
  };
}

export function mapSubmissionNoteToDto(
  doc: PopulatedNoteInput,
): SubmissionNoteDto {
  const author =
    typeof doc.authorId === 'object' && 'fullNameAr' in doc.authorId
      ? doc.authorId
      : null;

  return {
    id: doc._id.toHexString(),
    submissionId: doc.submissionId.toHexString(),
    noteType: doc.noteType as SubmissionNoteType,
    eventSummaryAr: doc.eventSummaryAr,
    author: {
      id: author ? author._id.toHexString() : (doc.authorId as Types.ObjectId).toHexString(),
      fullNameAr: author?.fullNameAr ?? '',
      role: doc.authorRole as UserRole,
      jobTitleAr: doc.authorJobTitleAr as UserJobTitleAr,
    },
    contentAr: doc.contentAr ?? null,
    linkedVersionNumber: doc.linkedVersionNumber ?? null,
    fromStatus: (doc.fromStatus as SubmissionStatus | null) ?? null,
    toStatus: (doc.toStatus as SubmissionStatus | null) ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export function buildSubmissionDetailDto(params: {
  actor: AuthenticatedActor;
  submissionDoc: PopulatedSubmissionInput;
  versions: readonly PopulatedVersionInput[];
  notes: readonly PopulatedNoteInput[];
}): SubmissionDetailDto {
  const { actor, submissionDoc, versions, notes } = params;
  const baseDto = mapSubmissionToDto(submissionDoc);
  const event = submissionDoc.eventId as EventRaw;
  const actorCtx = toSubmissionActor(actor);

  const snapshot: SubmissionStateSnapshot = {
    status: baseDto.status,
    facultyId: baseDto.facultyId,
    assignedReviewerId: baseDto.assignedReviewerId,
    currentVersionNumber: baseDto.currentVersionNumber,
    reviewedVersionNumber: baseDto.reviewedVersionNumber,
    reviewedByReviewerId: baseDto.reviewedByReviewerId,
    eventIsClosed: event.isClosed,
    eventIsVisibleToUnits: event.isVisibleToUnits,
  };

  return {
    ...baseDto,
    versions: versions.map(mapDocumentVersionToDto),
    notes: notes.map(mapSubmissionNoteToDto),
    allowedActions: getAllowedStatusActionsForActor(actorCtx, snapshot),
    canUploadVersion: validateUploadEligibility({
      actor: actorCtx,
      submission: snapshot,
    }).valid,
    canAssignReviewer: validateReviewerAssignmentEligibility({
      actor: actorCtx,
      submission: snapshot,
    }).valid,
    canAddConversationNote:
      !event.isClosed && actor.role !== USER_ROLES.SYSTEM_ADMIN,
  };
}

export function emitSubmissionRealtimeUpdates(params: {
  submission: SubmissionRaw;
  isVisibleToUnits: boolean;
  includeDashboardInvalidation: boolean;
}): void {
  const { submission, isVisibleToUnits, includeDashboardInvalidation } = params;
  const facultyId = submission.facultyId.toHexString();
  const programId = submission.programId
    ? submission.programId.toHexString()
    : null;

  SocketProvider.emitSubmissionUpdated({
    payload: {
      submissionId: submission._id.toHexString(),
      eventId: submission.eventId.toHexString(),
      facultyId,
      programId,
      status: submission.status as SubmissionStatus,
      currentVersionNumber: submission.currentVersionNumber,
      updatedAt: submission.updatedAt.toISOString(),
    },
    isVisibleToUnits,
    assignedReviewerId: submission.assignedReviewerId
      ? submission.assignedReviewerId.toHexString()
      : null,
  });

  if (!includeDashboardInvalidation) {
    return;
  }

  SocketProvider.emitDashboardInvalidate({
    payload: { scope: 'UNIVERSITY' },
    isVisibleToUnits,
  });
  SocketProvider.emitDashboardInvalidate({
    payload: { scope: 'FACULTY', facultyId },
    isVisibleToUnits,
  });
  if (programId) {
    SocketProvider.emitDashboardInvalidate({
      payload: { scope: 'PROGRAM', facultyId, programId },
      isVisibleToUnits,
    });
  }
}
