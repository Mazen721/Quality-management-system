import type { Types } from 'mongoose';
import {
  SUBMISSION_STATUSES,
  type AllowedFileFormat,
  type EventDetailDto,
  type EventDto,
  type EventPriority,
  type EventProgressSummaryDto,
  type EventScope,
  type EventSubmissionSlotDto,
  type EventTargetFacultySummaryDto,
  type EventTargetProgramSummaryDto,
  type StandardRefDto,
  type SubmissionStatus,
  type SubmissionTargetType,
} from '@qms/shared';

export interface PopulatedEventFaculty {
  _id: Types.ObjectId;
  nameAr: string;
  code: string;
  isActive: boolean;
}

export interface PopulatedEventProgram {
  _id: Types.ObjectId;
  facultyId: Types.ObjectId;
  nameAr: string;
  code: string;
  isActive: boolean;
}

export interface EventMapperInput {
  _id: Types.ObjectId;
  titleAr: string;
  documentCategoryAr: string;
  descriptionAr: string;
  dueDate: Date;
  priority: string;
  scope: string;
  targetFacultyId?: Types.ObjectId | PopulatedEventFaculty | null;
  targetProgramId?: Types.ObjectId | PopulatedEventProgram | null;
  allowedFormats: string[];
  maxFileSizeMb: number;
  isVisibleToUnits: boolean;
  hasBeenPublished: boolean;
  firstPublishedAt?: Date | null;
  isClosed: boolean;
  closedAt?: Date | null;
  closedById?: Types.ObjectId | null;
  standardRef?: {
    standardId?: Types.ObjectId | null;
    standardCode?: string | null;
    criterionCode?: string | null;
    domainNameAr?: string | null;
  } | null;
  createdById: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubmissionSlotMapperInput {
  _id: Types.ObjectId;
  eventId: Types.ObjectId;
  targetType: string;
  facultyId: Types.ObjectId | PopulatedEventFaculty;
  programId?: Types.ObjectId | PopulatedEventProgram | null;
  status: string;
  currentVersionNumber: number;
  assignedReviewerId?: Types.ObjectId | null;
  requiresReviewerReassignment: boolean;
  lastUploadedAt?: Date | null;
  updatedAt: Date;
}

function isPopulatedFaculty(
  value: Types.ObjectId | PopulatedEventFaculty | null | undefined,
): value is PopulatedEventFaculty {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    'nameAr' in value &&
    'code' in value
  );
}

function isPopulatedProgram(
  value: Types.ObjectId | PopulatedEventProgram | null | undefined,
): value is PopulatedEventProgram {
  return (
    value !== null &&
    value !== undefined &&
    typeof value === 'object' &&
    'nameAr' in value &&
    'facultyId' in value
  );
}

export function isSubmissionOverdue(
  status: string,
  dueDate: Date,
  isClosed: boolean,
  now: Date,
): boolean {
  return (
    !isClosed &&
    now > dueDate &&
    status !== SUBMISSION_STATUSES.FINALLY_APPROVED &&
    status !== SUBMISSION_STATUSES.CANCELLED
  );
}

export function createEmptyProgressSummary(): EventProgressSummaryDto {
  return {
    totalSlots: 0,
    requiredCount: 0,
    uploadedReadyCount: 0,
    underReviewCount: 0,
    reviewedCount: 0,
    needsModificationCount: 0,
    rejectedCount: 0,
    cancelledCount: 0,
    finallyApprovedCount: 0,
    overdueCount: 0,
    completionRate: 0,
  };
}

const STATUS_COUNT_KEYS: Record<
  SubmissionStatus,
  keyof Omit<EventProgressSummaryDto, 'totalSlots' | 'overdueCount' | 'completionRate'>
> = {
  [SUBMISSION_STATUSES.REQUIRED]: 'requiredCount',
  [SUBMISSION_STATUSES.UPLOADED_READY]: 'uploadedReadyCount',
  [SUBMISSION_STATUSES.UNDER_REVIEW]: 'underReviewCount',
  [SUBMISSION_STATUSES.REVIEWED]: 'reviewedCount',
  [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: 'needsModificationCount',
  [SUBMISSION_STATUSES.REJECTED]: 'rejectedCount',
  [SUBMISSION_STATUSES.CANCELLED]: 'cancelledCount',
  [SUBMISSION_STATUSES.FINALLY_APPROVED]: 'finallyApprovedCount',
};

export function computeEventProgress(
  slots: ReadonlyArray<{ status: string }>,
  dueDate: Date,
  isClosed: boolean,
  now = new Date(),
): EventProgressSummaryDto {
  const summary = createEmptyProgressSummary();
  summary.totalSlots = slots.length;

  for (const slot of slots) {
    const status = slot.status as SubmissionStatus;
    const countKey = STATUS_COUNT_KEYS[status];
    if (countKey) {
      summary[countKey] += 1;
    }
    if (isSubmissionOverdue(status, dueDate, isClosed, now)) {
      summary.overdueCount += 1;
    }
  }

  const activeSlotsCount = summary.totalSlots - summary.cancelledCount;
  summary.completionRate =
    activeSlotsCount > 0
      ? Number(((summary.finallyApprovedCount / activeSlotsCount) * 100).toFixed(1))
      : 0;

  return summary;
}

function mapStandardRef(
  ref: EventMapperInput['standardRef'],
): StandardRefDto | null {
  if (!ref) return null;
  const mapped: NonNullable<StandardRefDto> = {};
  if (ref.standardId) mapped.standardId = ref.standardId.toHexString();
  if (ref.standardCode) mapped.standardCode = ref.standardCode;
  if (ref.criterionCode) mapped.criterionCode = ref.criterionCode;
  if (ref.domainNameAr) mapped.domainNameAr = ref.domainNameAr;
  return Object.keys(mapped).length > 0 ? mapped : null;
}

export function mapEventToDto(
  doc: EventMapperInput,
  progress: EventProgressSummaryDto,
): EventDto {
  let targetFacultyId: string | null = null;
  let targetFaculty: EventTargetFacultySummaryDto | null = null;

  if (isPopulatedFaculty(doc.targetFacultyId)) {
    targetFacultyId = doc.targetFacultyId._id.toHexString();
    targetFaculty = {
      id: targetFacultyId,
      nameAr: doc.targetFacultyId.nameAr,
      code: doc.targetFacultyId.code,
      isActive: doc.targetFacultyId.isActive,
    };
  } else if (doc.targetFacultyId) {
    targetFacultyId = doc.targetFacultyId.toHexString();
  }

  let targetProgramId: string | null = null;
  let targetProgram: EventTargetProgramSummaryDto | null = null;

  if (isPopulatedProgram(doc.targetProgramId)) {
    targetProgramId = doc.targetProgramId._id.toHexString();
    targetProgram = {
      id: targetProgramId,
      facultyId: doc.targetProgramId.facultyId.toHexString(),
      nameAr: doc.targetProgramId.nameAr,
      code: doc.targetProgramId.code,
      isActive: doc.targetProgramId.isActive,
    };
  } else if (doc.targetProgramId) {
    targetProgramId = doc.targetProgramId.toHexString();
  }

  return {
    id: doc._id.toHexString(),
    titleAr: doc.titleAr,
    documentCategoryAr: doc.documentCategoryAr,
    descriptionAr: doc.descriptionAr,
    dueDate: doc.dueDate.toISOString(),
    isOverdue: !doc.isClosed && progress.overdueCount > 0,
    priority: doc.priority as EventPriority,
    scope: doc.scope as EventScope,
    targetFacultyId,
    targetFaculty,
    targetProgramId,
    targetProgram,
    allowedFormats: doc.allowedFormats as AllowedFileFormat[],
    maxFileSizeMb: doc.maxFileSizeMb,
    isVisibleToUnits: doc.isVisibleToUnits,
    hasBeenPublished: doc.hasBeenPublished,
    firstPublishedAt: doc.firstPublishedAt ? doc.firstPublishedAt.toISOString() : null,
    isClosed: doc.isClosed,
    closedAt: doc.closedAt ? doc.closedAt.toISOString() : null,
    closedById: doc.closedById ? doc.closedById.toHexString() : null,
    standardRef: mapStandardRef(doc.standardRef),
    createdById: doc.createdById.toHexString(),
    progress,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function mapSubmissionSlotToDto(
  slot: SubmissionSlotMapperInput,
  dueDate: Date,
  isClosed: boolean,
  now = new Date(),
): EventSubmissionSlotDto {
  const populatedFaculty = isPopulatedFaculty(slot.facultyId) ? slot.facultyId : null;
  const facultyId = populatedFaculty
    ? populatedFaculty._id.toHexString()
    : (slot.facultyId as Types.ObjectId).toHexString();

  const populatedProgram = isPopulatedProgram(slot.programId) ? slot.programId : null;
  const programId = populatedProgram
    ? populatedProgram._id.toHexString()
    : slot.programId
      ? (slot.programId as Types.ObjectId).toHexString()
      : null;

  return {
    id: slot._id.toHexString(),
    eventId: slot.eventId.toHexString(),
    targetType: slot.targetType as SubmissionTargetType,
    facultyId,
    facultyNameAr: populatedFaculty?.nameAr ?? '',
    facultyCode: populatedFaculty?.code ?? '',
    programId,
    programNameAr: populatedProgram?.nameAr ?? null,
    programCode: populatedProgram?.code ?? null,
    status: slot.status as SubmissionStatus,
    isOverdue: isSubmissionOverdue(slot.status, dueDate, isClosed, now),
    currentVersionNumber: slot.currentVersionNumber,
    assignedReviewerId: slot.assignedReviewerId ? slot.assignedReviewerId.toHexString() : null,
    requiresReviewerReassignment: slot.requiresReviewerReassignment,
    lastUploadedAt: slot.lastUploadedAt ? slot.lastUploadedAt.toISOString() : null,
    updatedAt: slot.updatedAt.toISOString(),
  };
}

export function mapEventDetailToDto(
  doc: EventMapperInput,
  slots: readonly SubmissionSlotMapperInput[],
  now = new Date(),
): EventDetailDto {
  const progress = computeEventProgress(slots, doc.dueDate, doc.isClosed, now);
  return {
    ...mapEventToDto(doc, progress),
    submissions: slots.map((slot) =>
      mapSubmissionSlotToDto(slot, doc.dueDate, doc.isClosed, now),
    ),
  };
}
