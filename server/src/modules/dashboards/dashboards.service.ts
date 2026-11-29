import mongoose, { type PipelineStage, type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  EVENT_PRIORITIES,
  SUBMISSION_STATUSES,
  SUBMISSION_TARGET_TYPES,
  USER_ROLES,
  type DashboardPendingSubmissionDto,
  type DashboardRecentNoteDto,
  type DashboardSpotlightEventDto,
  type DashboardSummaryCountsDto,
  type DashboardVisibilityMode,
  type EventPriority,
  type EventScope,
  type FacultyComparisonRowDto,
  type FacultyDashboardDto,
  type ProgramComparisonRowDto,
  type ProgramDashboardDto,
  type ProgramDocumentMatrixRowDto,
  type SubmissionNoteType,
  type SubmissionStatus,
  type SubmissionTargetType,
  type UniversityDashboardDto,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { EventModel } from '../events/event.model.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { ProgramModel } from '../hierarchy/program.model.js';
import { SubmissionNoteModel } from '../notes/submission-note.model.js';
import { SubmissionModel } from '../submissions/submission.model.js';

interface RawStatusGroupResult {
  _id: unknown;
  totalSlots: number;
  requiredCount: number;
  uploadedReadyCount: number;
  underReviewCount: number;
  reviewedCount: number;
  needsModificationCount: number;
  rejectedCount: number;
  cancelledCount: number;
  finallyApprovedCount: number;
  overdueCount: number;
}

const TERMINAL_NO_OVERDUE_STATUSES = [
  SUBMISSION_STATUSES.FINALLY_APPROVED,
  SUBMISSION_STATUSES.CANCELLED,
];

function createEmptySummary(): DashboardSummaryCountsDto {
  return {
    totalSlots: 0,
    activeSlots: 0,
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

function finalizeSummary(raw?: Partial<RawStatusGroupResult> | null): DashboardSummaryCountsDto {
  if (!raw) return createEmptySummary();
  const totalSlots = raw.totalSlots ?? 0;
  const cancelledCount = raw.cancelledCount ?? 0;
  const activeSlots = Math.max(0, totalSlots - cancelledCount);
  const finallyApprovedCount = raw.finallyApprovedCount ?? 0;

  return {
    totalSlots,
    activeSlots,
    requiredCount: raw.requiredCount ?? 0,
    uploadedReadyCount: raw.uploadedReadyCount ?? 0,
    underReviewCount: raw.underReviewCount ?? 0,
    reviewedCount: raw.reviewedCount ?? 0,
    needsModificationCount: raw.needsModificationCount ?? 0,
    rejectedCount: raw.rejectedCount ?? 0,
    cancelledCount,
    finallyApprovedCount,
    overdueCount: raw.overdueCount ?? 0,
    completionRate:
      activeSlots > 0
        ? Number(((finallyApprovedCount / activeSlots) * 100).toFixed(1))
        : 0,
  };
}

function combineSummaries(
  left: DashboardSummaryCountsDto,
  right: DashboardSummaryCountsDto,
): DashboardSummaryCountsDto {
  const totalSlots = left.totalSlots + right.totalSlots;
  const cancelledCount = left.cancelledCount + right.cancelledCount;
  const activeSlots = Math.max(0, totalSlots - cancelledCount);
  const finallyApprovedCount =
    left.finallyApprovedCount + right.finallyApprovedCount;

  return {
    totalSlots,
    activeSlots,
    requiredCount: left.requiredCount + right.requiredCount,
    uploadedReadyCount: left.uploadedReadyCount + right.uploadedReadyCount,
    underReviewCount: left.underReviewCount + right.underReviewCount,
    reviewedCount: left.reviewedCount + right.reviewedCount,
    needsModificationCount:
      left.needsModificationCount + right.needsModificationCount,
    rejectedCount: left.rejectedCount + right.rejectedCount,
    cancelledCount,
    finallyApprovedCount,
    overdueCount: left.overdueCount + right.overdueCount,
    completionRate:
      activeSlots > 0
        ? Number(((finallyApprovedCount / activeSlots) * 100).toFixed(1))
        : 0,
  };
}

function buildStatusGroupFields(): Record<string, unknown> {
  return {
    totalSlots: { $sum: 1 },
    requiredCount: {
      $sum: { $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.REQUIRED] }, 1, 0] },
    },
    uploadedReadyCount: {
      $sum: {
        $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.UPLOADED_READY] }, 1, 0],
      },
    },
    underReviewCount: {
      $sum: {
        $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.UNDER_REVIEW] }, 1, 0],
      },
    },
    reviewedCount: {
      $sum: { $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.REVIEWED] }, 1, 0] },
    },
    needsModificationCount: {
      $sum: {
        $cond: [
          { $eq: ['$status', SUBMISSION_STATUSES.NEEDS_MODIFICATION] },
          1,
          0,
        ],
      },
    },
    rejectedCount: {
      $sum: { $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.REJECTED] }, 1, 0] },
    },
    cancelledCount: {
      $sum: { $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.CANCELLED] }, 1, 0] },
    },
    finallyApprovedCount: {
      $sum: {
        $cond: [{ $eq: ['$status', SUBMISSION_STATUSES.FINALLY_APPROVED] }, 1, 0],
      },
    },
    overdueCount: { $sum: { $cond: ['$isOverdue', 1, 0] } },
  };
}

function buildOverdueFieldExpression(now: Date): Record<string, unknown> {
  return {
    $and: [
      { $eq: ['$event.isClosed', false] },
      { $gt: [now, '$event.dueDate'] },
      { $not: [{ $in: ['$status', TERMINAL_NO_OVERDUE_STATUSES] }] },
    ],
  };
}

function assertVisibilityModeAllowed(
  actor: AuthenticatedActor,
  visibilityMode: DashboardVisibilityMode,
): void {
  if (visibilityMode === 'staged' && actor.role !== USER_ROLES.CENTER_ADMIN) {
    throw new AppError({
      statusCode: 403,
      code: API_ERROR_CODES.FORBIDDEN_ROLE,
      messageAr: 'معاينة المسودات غير الظاهرة مقتصرة على إدارة المركز فقط.',
    });
  }
}

export class DashboardsService {
  static async getUniversityDashboard(
    actor: AuthenticatedActor,
    visibilityMode: DashboardVisibilityMode,
  ): Promise<UniversityDashboardDto> {
    if (actor.role !== USER_ROLES.CENTER_ADMIN) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
        messageAr: 'لوحة متابعة مستوى الجامعة متاحة لإدارة المركز فقط.',
      });
    }

    const now = new Date();
    const isVisibleToUnits = visibilityMode === 'published';

    const [summaryRows, spotlightRows, facultyRows] = await Promise.all([
      SubmissionModel.aggregate<RawStatusGroupResult>([
        {
          $lookup: {
            from: 'events',
            localField: 'eventId',
            foreignField: '_id',
            as: 'event',
          },
        },
        { $unwind: '$event' },
        { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
        { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
        { $group: { _id: null, ...buildStatusGroupFields() } },
      ]),
      this.aggregateSpotlightEvents(isVisibleToUnits, now),
      this.aggregateFacultyComparison(isVisibleToUnits, now),
    ]);

    return {
      visibilityMode,
      summary: finalizeSummary(summaryRows[0]),
      urgentOverdueEvents: spotlightRows,
      facultyComparison: facultyRows,
    };
  }

  private static async aggregateSpotlightEvents(
    isVisibleToUnits: boolean,
    now: Date,
  ): Promise<DashboardSpotlightEventDto[]> {
    interface RawSpotlightRow {
      _id: Types.ObjectId;
      titleAr: string;
      documentCategoryAr: string;
      dueDate: Date;
      priority: string;
      scope: string;
      isVisibleToUnits: boolean;
      isClosed: boolean;
      totalSlots: number;
      cancelledCount: number;
      finallyApprovedCount: number;
      overdueCount: number;
    }

    const pipeline: PipelineStage[] = [
      { $match: { isVisibleToUnits } },
      {
        $lookup: {
          from: 'submissions',
          localField: '_id',
          foreignField: 'eventId',
          as: 'slots',
        },
      },
      {
        $addFields: {
          totalSlots: { $size: '$slots' },
          cancelledCount: {
            $size: {
              $filter: {
                input: '$slots',
                as: 'slot',
                cond: { $eq: ['$$slot.status', SUBMISSION_STATUSES.CANCELLED] },
              },
            },
          },
          finallyApprovedCount: {
            $size: {
              $filter: {
                input: '$slots',
                as: 'slot',
                cond: {
                  $eq: ['$$slot.status', SUBMISSION_STATUSES.FINALLY_APPROVED],
                },
              },
            },
          },
          overdueCount: {
            $cond: [
              { $and: [{ $eq: ['$isClosed', false] }, { $gt: [now, '$dueDate'] }] },
              {
                $size: {
                  $filter: {
                    input: '$slots',
                    as: 'slot',
                    cond: {
                      $not: [{ $in: ['$$slot.status', TERMINAL_NO_OVERDUE_STATUSES] }],
                    },
                  },
                },
              },
              0,
            ],
          },
        },
      },
      {
        $match: {
          $or: [
            { priority: EVENT_PRIORITIES.URGENT, isClosed: false },
            { overdueCount: { $gt: 0 } },
          ],
        },
      },
      { $sort: { overdueCount: -1, dueDate: 1 } },
      { $limit: 12 },
      { $project: { slots: 0 } },
    ];

    const rows = await EventModel.aggregate<RawSpotlightRow>(pipeline);
    return rows.map((row) => {
      const activeSlots = Math.max(0, row.totalSlots - row.cancelledCount);
      return {
        id: row._id.toHexString(),
        titleAr: row.titleAr,
        documentCategoryAr: row.documentCategoryAr,
        dueDate: row.dueDate.toISOString(),
        priority: row.priority as EventPriority,
        scope: row.scope as EventScope,
        isVisibleToUnits: row.isVisibleToUnits,
        isClosed: row.isClosed,
        isOverdue: !row.isClosed && row.overdueCount > 0,
        totalSlots: row.totalSlots,
        finallyApprovedCount: row.finallyApprovedCount,
        overdueCount: row.overdueCount,
        completionRate:
          activeSlots > 0
            ? Number(((row.finallyApprovedCount / activeSlots) * 100).toFixed(1))
            : 0,
      };
    });
  }

  private static async aggregateFacultyComparison(
    isVisibleToUnits: boolean,
    now: Date,
  ): Promise<FacultyComparisonRowDto[]> {
    interface RawFacultyRow {
      _id: Types.ObjectId;
      nameAr: string;
      code: string;
      isActive: boolean;
      stats: RawStatusGroupResult[];
    }

    const rows = await FacultyModel.aggregate<RawFacultyRow>([
      { $match: { isActive: true } },
      { $sort: { nameAr: 1 } },
      {
        $lookup: {
          from: 'submissions',
          let: { fId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$facultyId', '$$fId'] } } },
            {
              $lookup: {
                from: 'events',
                localField: 'eventId',
                foreignField: '_id',
                as: 'event',
              },
            },
            { $unwind: '$event' },
            { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
            { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
            { $group: { _id: null, ...buildStatusGroupFields() } },
          ],
          as: 'stats',
        },
      },
    ]);

    return rows.map((row) => {
      const summary = finalizeSummary(row.stats[0]);
      return {
        facultyId: row._id.toHexString(),
        nameAr: row.nameAr,
        code: row.code,
        isActive: row.isActive,
        totalSlots: summary.totalSlots,
        activeSlots: summary.activeSlots,
        uploadedOrInReview:
          summary.uploadedReadyCount +
          summary.underReviewCount +
          summary.reviewedCount,
        bottlenecksCount: summary.needsModificationCount + summary.rejectedCount,
        finallyApprovedCount: summary.finallyApprovedCount,
        overdueCount: summary.overdueCount,
        completionRate: summary.completionRate,
      };
    });
  }

  static async getFacultyDashboard(
    actor: AuthenticatedActor,
    facultyId: string,
    visibilityMode: DashboardVisibilityMode,
  ): Promise<FacultyDashboardDto> {
    assertVisibilityModeAllowed(actor, visibilityMode);

    if (
      actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
      actor.facultyId !== facultyId
    ) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'لا يمكنك الاطلاع على لوحة متابعة كلية أخرى.',
      });
    }

    const faculty = await FacultyModel.findById(facultyId)
      .select('_id nameAr code isActive')
      .lean<{ _id: Types.ObjectId; nameAr: string; code: string; isActive: boolean } | null>();

    if (!faculty) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الكلية المطلوبة غير موجودة.',
      });
    }

    const now = new Date();
    const isVisibleToUnits = visibilityMode === 'published';

    const [splitRows, programComparison, pendingActionItems, recentNotes] =
      await Promise.all([
        SubmissionModel.aggregate<RawStatusGroupResult>([
          { $match: { facultyId: faculty._id } },
          {
            $lookup: {
              from: 'events',
              localField: 'eventId',
              foreignField: '_id',
              as: 'event',
            },
          },
          { $unwind: '$event' },
          { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
          { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
          { $group: { _id: '$targetType', ...buildStatusGroupFields() } },
        ]),
        this.aggregateProgramComparison(faculty._id, isVisibleToUnits, now),
        this.aggregateFacultyPendingItems(faculty._id, isVisibleToUnits, now),
        this.aggregateFacultyRecentNotes(faculty._id, isVisibleToUnits),
      ]);

    const facultyRaw = splitRows.find(
      (r) => r._id === SUBMISSION_TARGET_TYPES.FACULTY,
    );
    const programRaw = splitRows.find(
      (r) => r._id === SUBMISSION_TARGET_TYPES.PROGRAM,
    );

    const facultyLevelSummary = finalizeSummary(facultyRaw);
    const programLevelSummary = finalizeSummary(programRaw);
    const combinedSummary = combineSummaries(
      facultyLevelSummary,
      programLevelSummary,
    );

    return {
      visibilityMode,
      faculty: {
        id: faculty._id.toHexString(),
        nameAr: faculty.nameAr,
        code: faculty.code,
        isActive: faculty.isActive,
      },
      combinedSummary,
      facultyLevelSummary,
      programLevelSummary,
      programComparison,
      pendingActionItems,
      recentNotes,
    };
  }

  private static async aggregateProgramComparison(
    facultyObjectId: Types.ObjectId,
    isVisibleToUnits: boolean,
    now: Date,
  ): Promise<ProgramComparisonRowDto[]> {
    interface RawProgramRow {
      _id: Types.ObjectId;
      nameAr: string;
      code: string;
      degreeTypeAr: string;
      isActive: boolean;
      stats: RawStatusGroupResult[];
    }

    const rows = await ProgramModel.aggregate<RawProgramRow>([
      { $match: { facultyId: facultyObjectId, isActive: true } },
      { $sort: { nameAr: 1 } },
      {
        $lookup: {
          from: 'submissions',
          let: { pId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$programId', '$$pId'] },
                    { $eq: ['$targetType', SUBMISSION_TARGET_TYPES.PROGRAM] },
                  ],
                },
              },
            },
            {
              $lookup: {
                from: 'events',
                localField: 'eventId',
                foreignField: '_id',
                as: 'event',
              },
            },
            { $unwind: '$event' },
            { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
            { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
            { $group: { _id: null, ...buildStatusGroupFields() } },
          ],
          as: 'stats',
        },
      },
    ]);

    return rows.map((row) => {
      const summary = finalizeSummary(row.stats[0]);
      return {
        programId: row._id.toHexString(),
        nameAr: row.nameAr,
        code: row.code,
        degreeTypeAr: row.degreeTypeAr,
        isActive: row.isActive,
        totalSlots: summary.totalSlots,
        activeSlots: summary.activeSlots,
        uploadedOrInReview:
          summary.uploadedReadyCount +
          summary.underReviewCount +
          summary.reviewedCount,
        bottlenecksCount: summary.needsModificationCount + summary.rejectedCount,
        finallyApprovedCount: summary.finallyApprovedCount,
        overdueCount: summary.overdueCount,
        readinessScore: summary.completionRate,
      };
    });
  }

  private static async aggregateFacultyPendingItems(
    facultyObjectId: Types.ObjectId,
    isVisibleToUnits: boolean,
    now: Date,
  ): Promise<DashboardPendingSubmissionDto[]> {
    interface RawPendingRow {
      _id: Types.ObjectId;
      eventId: Types.ObjectId;
      targetType: string;
      programId?: Types.ObjectId | null;
      status: string;
      currentVersionNumber: number;
      updatedAt: Date;
      isOverdue: boolean;
      event: {
        titleAr: string;
        documentCategoryAr: string;
        priority: string;
        dueDate: Date;
      };
      program?: {
        nameAr: string;
      } | null;
    }

    const rows = await SubmissionModel.aggregate<RawPendingRow>([
      { $match: { facultyId: facultyObjectId } },
      {
        $lookup: {
          from: 'events',
          localField: 'eventId',
          foreignField: '_id',
          as: 'event',
        },
      },
      { $unwind: '$event' },
      { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
      { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
      {
        $match: {
          $or: [
            {
              status: {
                $in: [
                  SUBMISSION_STATUSES.REQUIRED,
                  SUBMISSION_STATUSES.NEEDS_MODIFICATION,
                  SUBMISSION_STATUSES.REJECTED,
                ],
              },
            },
            { isOverdue: true },
          ],
        },
      },
      {
        $lookup: {
          from: 'programs',
          localField: 'programId',
          foreignField: '_id',
          as: 'program',
        },
      },
      {
        $unwind: {
          path: '$program',
          preserveNullAndEmptyArrays: true,
        },
      },
      { $sort: { isOverdue: -1, 'event.dueDate': 1, updatedAt: -1 } },
      { $limit: 25 },
    ]);

    return rows.map((row) => ({
      submissionId: row._id.toHexString(),
      eventId: row.eventId.toHexString(),
      eventTitleAr: row.event.titleAr,
      documentCategoryAr: row.event.documentCategoryAr,
      targetType: row.targetType as SubmissionTargetType,
      programId: row.programId ? row.programId.toHexString() : null,
      programNameAr: row.program?.nameAr ?? null,
      status: row.status as SubmissionStatus,
      priority: row.event.priority as EventPriority,
      dueDate: row.event.dueDate.toISOString(),
      isOverdue: row.isOverdue,
      currentVersionNumber: row.currentVersionNumber,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  private static async aggregateFacultyRecentNotes(
    facultyObjectId: Types.ObjectId,
    isVisibleToUnits: boolean,
  ): Promise<DashboardRecentNoteDto[]> {
    interface RawRecentNoteRow {
      _id: Types.ObjectId;
      submissionId: Types.ObjectId;
      eventId: Types.ObjectId;
      noteType: string;
      eventSummaryAr: string;
      contentAr?: string | null;
      fromStatus?: string | null;
      toStatus?: string | null;
      createdAt: Date;
      event: { titleAr: string };
      submission?: { targetType: string; programId?: Types.ObjectId | null } | null;
      program?: { nameAr: string } | null;
      author?: { fullNameAr: string; jobTitleAr: string } | null;
      authorJobTitleAr: string;
    }

    const rows = await SubmissionNoteModel.aggregate<RawRecentNoteRow>([
      { $match: { facultyId: facultyObjectId } },
      {
        $lookup: {
          from: 'events',
          localField: 'eventId',
          foreignField: '_id',
          as: 'event',
        },
      },
      { $unwind: '$event' },
      { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
      { $sort: { createdAt: -1 } },
      { $limit: 15 },
      {
        $lookup: {
          from: 'submissions',
          localField: 'submissionId',
          foreignField: '_id',
          as: 'submission',
        },
      },
      { $unwind: { path: '$submission', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'programs',
          localField: 'submission.programId',
          foreignField: '_id',
          as: 'program',
        },
      },
      { $unwind: { path: '$program', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'users',
          localField: 'authorId',
          foreignField: '_id',
          as: 'author',
        },
      },
      { $unwind: { path: '$author', preserveNullAndEmptyArrays: true } },
    ]);

    return rows.map((row) => ({
      id: row._id.toHexString(),
      submissionId: row.submissionId.toHexString(),
      eventId: row.eventId.toHexString(),
      eventTitleAr: row.event.titleAr,
      targetType:
        (row.submission?.targetType as SubmissionTargetType) ??
        SUBMISSION_TARGET_TYPES.FACULTY,
      programNameAr: row.program?.nameAr ?? null,
      noteType: row.noteType as SubmissionNoteType,
      eventSummaryAr: row.eventSummaryAr,
      contentAr: row.contentAr ?? null,
      authorNameAr: row.author?.fullNameAr ?? 'مستخدم النظام',
      authorJobTitleAr: row.author?.jobTitleAr ?? row.authorJobTitleAr,
      fromStatus: (row.fromStatus as SubmissionStatus | null) ?? null,
      toStatus: (row.toStatus as SubmissionStatus | null) ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  static async getProgramDashboard(
    actor: AuthenticatedActor,
    programId: string,
    visibilityMode: DashboardVisibilityMode,
  ): Promise<ProgramDashboardDto> {
    assertVisibilityModeAllowed(actor, visibilityMode);

    if (!mongoose.Types.ObjectId.isValid(programId)) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'معرف البرنامج الأكاديمي غير صالح.',
      });
    }

    const program = await ProgramModel.findById(programId)
      .select('_id facultyId nameAr code degreeTypeAr isActive')
      .lean<{
        _id: Types.ObjectId;
        facultyId: Types.ObjectId;
        nameAr: string;
        code: string;
        degreeTypeAr: string;
        isActive: boolean;
      } | null>();

    if (!program) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'البرنامج الأكاديمي المطلوب غير موجود.',
      });
    }

    if (
      actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
      program.facultyId.toHexString() !== actor.facultyId
    ) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'لا يمكنك الاطلاع على لوحة متابعة برنامج يتبع كلية أخرى.',
      });
    }

    const faculty = await FacultyModel.findById(program.facultyId)
      .select('nameAr code')
      .lean<{ nameAr: string; code: string } | null>();

    const now = new Date();
    const isVisibleToUnits = visibilityMode === 'published';

    interface RawMatrixRow {
      _id: Types.ObjectId;
      eventId: Types.ObjectId;
      status: string;
      currentVersionNumber: number;
      lastUploadedAt?: Date | null;
      reviewedAt?: Date | null;
      finallyApprovedAt?: Date | null;
      requiresReviewerReassignment: boolean;
      isOverdue: boolean;
      event: {
        titleAr: string;
        documentCategoryAr: string;
        priority: string;
        dueDate: Date;
        isVisibleToUnits: boolean;
        isClosed: boolean;
      };
      reviewer?: {
        _id: Types.ObjectId;
        fullNameAr: string;
        isActive: boolean;
      } | null;
    }

    const [summaryRows, matrixRows] = await Promise.all([
      SubmissionModel.aggregate<RawStatusGroupResult>([
        {
          $match: {
            programId: program._id,
            targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
          },
        },
        {
          $lookup: {
            from: 'events',
            localField: 'eventId',
            foreignField: '_id',
            as: 'event',
          },
        },
        { $unwind: '$event' },
        { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
        { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
        { $group: { _id: null, ...buildStatusGroupFields() } },
      ]),
      SubmissionModel.aggregate<RawMatrixRow>([
        {
          $match: {
            programId: program._id,
            targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
          },
        },
        {
          $lookup: {
            from: 'events',
            localField: 'eventId',
            foreignField: '_id',
            as: 'event',
          },
        },
        { $unwind: '$event' },
        { $match: { 'event.isVisibleToUnits': isVisibleToUnits } },
        { $addFields: { isOverdue: buildOverdueFieldExpression(now) } },
        {
          $lookup: {
            from: 'users',
            localField: 'assignedReviewerId',
            foreignField: '_id',
            as: 'reviewer',
          },
        },
        { $unwind: { path: '$reviewer', preserveNullAndEmptyArrays: true } },
        { $sort: { isOverdue: -1, 'event.dueDate': 1 } },
      ]),
    ]);

    const summary = finalizeSummary(summaryRows[0]);
    const isCenterAdmin = actor.role === USER_ROLES.CENTER_ADMIN;

    const documentMatrix: ProgramDocumentMatrixRowDto[] = matrixRows.map(
      (row) => ({
        submissionId: row._id.toHexString(),
        eventId: row.eventId.toHexString(),
        eventTitleAr: row.event.titleAr,
        documentCategoryAr: row.event.documentCategoryAr,
        priority: row.event.priority as EventPriority,
        dueDate: row.event.dueDate.toISOString(),
        isVisibleToUnits: row.event.isVisibleToUnits,
        isClosed: row.event.isClosed,
        isOverdue: row.isOverdue,
        status: row.status as SubmissionStatus,
        currentVersionNumber: row.currentVersionNumber,
        lastUploadedAt: row.lastUploadedAt
          ? row.lastUploadedAt.toISOString()
          : null,
        reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
        finallyApprovedAt: row.finallyApprovedAt
          ? row.finallyApprovedAt.toISOString()
          : null,
        requiresReviewerReassignment: row.requiresReviewerReassignment,
        assignedReviewer:
          isCenterAdmin && row.reviewer
            ? {
                id: row.reviewer._id.toHexString(),
                fullNameAr: row.reviewer.fullNameAr,
                isActive: row.reviewer.isActive,
              }
            : null,
      }),
    );

    return {
      visibilityMode,
      program: {
        id: program._id.toHexString(),
        facultyId: program.facultyId.toHexString(),
        facultyNameAr: faculty?.nameAr ?? '',
        facultyCode: faculty?.code ?? '',
        nameAr: program.nameAr,
        code: program.code,
        degreeTypeAr: program.degreeTypeAr,
        isActive: program.isActive,
      },
      readinessScore: summary.completionRate,
      summary,
      documentMatrix,
    };
  }
}
