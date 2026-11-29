import mongoose, { type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  EVENT_PRIORITY_LABELS_AR,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_TARGET_TYPES,
  USER_ROLES,
  type DashboardSummaryCountsDto,
  type EventPriority,
  type ReportFilterQuery,
  type SubmissionStatus,
  type SubmissionTargetType,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { getVisibleEventIds } from '../../middlewares/rbac.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { escapeRegex } from '../../utils/regex.js';
import { isSubmissionOverdue } from '../events/event.mapper.js';
import { EventModel } from '../events/event.model.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { ProgramModel } from '../hierarchy/program.model.js';
import { SubmissionModel } from '../submissions/submission.model.js';
import { ExcelReportBuilder } from './excel-report.builder.js';
import { PdfReportRenderer } from './pdf-report.renderer.js';
import {
  formatReportDate,
  normalizeEndOfDay,
  type SubmissionReportPayload,
  type SubmissionReportRow,
} from './report-types.js';

const MAX_EXPORT_ROWS = 500;

interface PopulatedReportSubmission {
  _id: Types.ObjectId;
  targetType: string;
  status: string;
  currentVersionNumber: number;
  lastUploadedAt?: Date | null;
  reviewedAt?: Date | null;
  finallyApprovedAt?: Date | null;
  eventId: {
    _id: Types.ObjectId;
    titleAr: string;
    documentCategoryAr: string;
    priority: string;
    dueDate: Date;
    isVisibleToUnits: boolean;
    isClosed: boolean;
  };
  facultyId: {
    _id: Types.ObjectId;
    nameAr: string;
    code: string;
  };
  programId?: {
    _id: Types.ObjectId;
    nameAr: string;
  } | null;
  assignedReviewerId?: {
    _id: Types.ObjectId;
    fullNameAr: string;
  } | null;
}

function computeSummaryFromRows(
  rows: readonly SubmissionReportRow[],
): DashboardSummaryCountsDto {
  const counts: Record<SubmissionStatus, number> = {
    [SUBMISSION_STATUSES.REQUIRED]: 0,
    [SUBMISSION_STATUSES.UPLOADED_READY]: 0,
    [SUBMISSION_STATUSES.UNDER_REVIEW]: 0,
    [SUBMISSION_STATUSES.REVIEWED]: 0,
    [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: 0,
    [SUBMISSION_STATUSES.REJECTED]: 0,
    [SUBMISSION_STATUSES.CANCELLED]: 0,
    [SUBMISSION_STATUSES.FINALLY_APPROVED]: 0,
  };

  let overdueCount = 0;
  for (const row of rows) {
    counts[row.status] += 1;
    if (row.isOverdue) overdueCount += 1;
  }

  const totalSlots = rows.length;
  const cancelledCount = counts[SUBMISSION_STATUSES.CANCELLED];
  const activeSlots = Math.max(0, totalSlots - cancelledCount);
  const finallyApprovedCount = counts[SUBMISSION_STATUSES.FINALLY_APPROVED];

  return {
    totalSlots,
    activeSlots,
    requiredCount: counts[SUBMISSION_STATUSES.REQUIRED],
    uploadedReadyCount: counts[SUBMISSION_STATUSES.UPLOADED_READY],
    underReviewCount: counts[SUBMISSION_STATUSES.UNDER_REVIEW],
    reviewedCount: counts[SUBMISSION_STATUSES.REVIEWED],
    needsModificationCount: counts[SUBMISSION_STATUSES.NEEDS_MODIFICATION],
    rejectedCount: counts[SUBMISSION_STATUSES.REJECTED],
    cancelledCount,
    finallyApprovedCount,
    overdueCount,
    completionRate:
      activeSlots > 0
        ? Number(((finallyApprovedCount / activeSlots) * 100).toFixed(1))
        : 0,
  };
}

function buildFilterSummaryText(filters: ReportFilterQuery): string {
  const parts: string[] = [];

  if (filters.level === 'UNIVERSITY') parts.push('المستوى: الجامعة');
  else if (filters.level === 'FACULTY') parts.push('المستوى: الكلية');
  else if (filters.level === 'PROGRAM') parts.push('المستوى: البرنامج الأكاديمي');

  if (filters.documentCategoryAr) {
    parts.push(`التصنيف: ${filters.documentCategoryAr}`);
  }
  if (filters.status) {
    parts.push(`الحالة: ${SUBMISSION_STATUS_LABELS_AR[filters.status]}`);
  }
  if (filters.priority) {
    parts.push(`الأولوية: ${EVENT_PRIORITY_LABELS_AR[filters.priority]}`);
  }
  if (filters.fromDate) {
    parts.push(`من: ${formatReportDate(filters.fromDate)}`);
  }
  if (filters.toDate) {
    parts.push(`إلى: ${formatReportDate(filters.toDate)}`);
  }

  return parts.length > 0 ? parts.join(' | ') : 'جميع السجلات المصرح بها';
}

export class ReportsService {
  private static async enforceReportScope(
    actor: AuthenticatedActor,
    filters: ReportFilterQuery,
  ): Promise<Types.ObjectId | null> {
    if (actor.role === USER_ROLES.CENTER_ADMIN) {
      return filters.facultyId
        ? new mongoose.Types.ObjectId(filters.facultyId)
        : null;
    }

    if (actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR || !actor.facultyObjectId) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
        messageAr: 'ليس لديك صلاحية استخراج هذا التقرير.',
      });
    }

    if (filters.level === 'UNIVERSITY') {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'لا يمكنك استخراج تقارير على مستوى الجامعة.',
      });
    }

    if (filters.facultyId && filters.facultyId !== actor.facultyId) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr: 'لا يمكنك استخراج تقارير تخص كلية أخرى.',
      });
    }

    if (filters.programId) {
      const program = await ProgramModel.findById(filters.programId)
        .select('facultyId')
        .lean<{ facultyId: Types.ObjectId } | null>();
      if (!program) {
        throw new AppError({
          statusCode: 404,
          code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
          messageAr: 'البرنامج الأكاديمي المحدد غير موجود.',
        });
      }
      if (program.facultyId.toHexString() !== actor.facultyId) {
        throw new AppError({
          statusCode: 403,
          code: API_ERROR_CODES.FORBIDDEN_SCOPE,
          messageAr: 'لا يمكنك استخراج تقارير لبرنامج يتبع كلية أخرى.',
        });
      }
    }

    return actor.facultyObjectId;
  }

  private static async buildSubmissionReportPayload(
    actor: AuthenticatedActor,
    filters: ReportFilterQuery,
  ): Promise<SubmissionReportPayload> {
    const scopedFacultyObjectId = await this.enforceReportScope(actor, filters);
    const isFacultyDirector = actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR;

    const eventMatch: Record<string, unknown> = {};
    if (isFacultyDirector) {
      const visibleIds = await getVisibleEventIds();
      if (filters.eventId) {
        const requestedEventId = new mongoose.Types.ObjectId(filters.eventId);
        const isVisible = visibleIds.some((id) => id.equals(requestedEventId));
        eventMatch._id = isVisible ? requestedEventId : { $in: [] };
      } else {
        eventMatch._id = { $in: visibleIds };
      }
    } else if (filters.eventId) {
      eventMatch._id = new mongoose.Types.ObjectId(filters.eventId);
    }
    if (filters.priority) {
      eventMatch.priority = filters.priority;
    }
    if (filters.documentCategoryAr) {
      eventMatch.documentCategoryAr = new RegExp(
        escapeRegex(filters.documentCategoryAr),
        'i',
      );
    }
    if (filters.fromDate || filters.toDate) {
      const dueDateRange: Record<string, Date> = {};
      if (filters.fromDate) dueDateRange.$gte = filters.fromDate;
      if (filters.toDate) dueDateRange.$lte = normalizeEndOfDay(filters.toDate);
      eventMatch.dueDate = dueDateRange;
    }

    const matchingEvents = await EventModel.find(eventMatch)
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>();
    const matchedEventIds = matchingEvents.map((e) => e._id);

    const submissionFilter: Record<string, unknown> = {
      eventId: { $in: matchedEventIds },
    };
    if (scopedFacultyObjectId) {
      submissionFilter.facultyId = scopedFacultyObjectId;
    }
    if (filters.programId) {
      submissionFilter.programId = new mongoose.Types.ObjectId(filters.programId);
    }
    if (filters.level === 'PROGRAM') {
      submissionFilter.targetType = SUBMISSION_TARGET_TYPES.PROGRAM;
    }
    if (filters.status) {
      submissionFilter.status = filters.status;
    }

    const docs = await SubmissionModel.find(submissionFilter)
      .sort({ updatedAt: -1 })
      .limit(MAX_EXPORT_ROWS)
      .populate('eventId', 'titleAr documentCategoryAr priority dueDate isVisibleToUnits isClosed')
      .populate('facultyId', 'nameAr code')
      .populate('programId', 'nameAr')
      .populate('assignedReviewerId', 'fullNameAr')
      .lean<PopulatedReportSubmission[]>();

    const now = new Date();
    const includeReviewerColumn = actor.role === USER_ROLES.CENTER_ADMIN;

    const rows: SubmissionReportRow[] = docs
      .filter((doc) => doc.eventId && doc.facultyId)
      .map((doc) => {
        const status = doc.status as SubmissionStatus;
        return {
          submissionId: doc._id.toHexString(),
          eventTitleAr: doc.eventId.titleAr,
          documentCategoryAr: doc.eventId.documentCategoryAr,
          targetType: doc.targetType as SubmissionTargetType,
          facultyNameAr: doc.facultyId.nameAr,
          facultyCode: doc.facultyId.code,
          programNameAr: doc.programId?.nameAr ?? null,
          priority: doc.eventId.priority as EventPriority,
          status,
          isOverdue: isSubmissionOverdue(
            status,
            doc.eventId.dueDate,
            doc.eventId.isClosed,
            now,
          ),
          isClosed: doc.eventId.isClosed,
          dueDate: doc.eventId.dueDate,
          currentVersionNumber: doc.currentVersionNumber,
          lastUploadedAt: doc.lastUploadedAt ?? null,
          reviewedAt: doc.reviewedAt ?? null,
          finallyApprovedAt: doc.finallyApprovedAt ?? null,
          assignedReviewerNameAr:
            includeReviewerColumn && doc.assignedReviewerId
              ? doc.assignedReviewerId.fullNameAr
              : null,
        };
      });

    let titleAr = 'تقرير متابعة وثائق الجودة والاعتماد الأكاديمي';
    if (isFacultyDirector && actor.facultyId) {
      const faculty = await FacultyModel.findById(actor.facultyId)
        .select('nameAr')
        .lean<{ nameAr: string } | null>();
      if (faculty) {
        titleAr = `تقرير متابعة وثائق الجودة — ${faculty.nameAr}`;
      }
    }

    return {
      titleAr,
      filterSummaryAr: buildFilterSummaryText(filters),
      generatedByAr: `${actor.fullNameAr} (${actor.jobTitleAr})`,
      generatedAt: now,
      includeReviewerColumn,
      summary: computeSummaryFromRows(rows),
      rows,
    };
  }

  static async exportSubmissionsExcel(
    actor: AuthenticatedActor,
    filters: ReportFilterQuery,
  ): Promise<Buffer> {
    const payload = await this.buildSubmissionReportPayload(actor, filters);
    return ExcelReportBuilder.buildSubmissionsWorkbook(payload);
  }

  static async exportSubmissionsPdf(
    actor: AuthenticatedActor,
    filters: ReportFilterQuery,
  ): Promise<Buffer> {
    const payload = await this.buildSubmissionReportPayload(actor, filters);
    return PdfReportRenderer.renderSubmissionsPdf(payload);
  }
}
