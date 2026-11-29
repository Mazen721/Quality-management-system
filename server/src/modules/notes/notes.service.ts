import type { Request } from 'express';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_NOTE_TYPES,
  USER_ROLES,
  type CreateSubmissionNoteInput,
  type SubmissionNoteDto,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { DocumentVersionModel } from '../submissions/document-version.model.js';
import {
  emitSubmissionRealtimeUpdates,
  loadAuthorizedSubmission,
  mapSubmissionNoteToDto,
  type PopulatedNoteInput,
} from '../submissions/submission.mapper.js';
import { SubmissionNoteModel } from './submission-note.model.js';

export class NotesService {
  static async createConversationNote(
    actor: AuthenticatedActor,
    submissionId: string,
    input: CreateSubmissionNoteInput,
    req: Request,
  ): Promise<SubmissionNoteDto> {
    if (actor.role === USER_ROLES.SYSTEM_ADMIN) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
        messageAr: 'مسؤول النظام لا يملك صلاحية إضافة ملاحظات على التسليمات.',
      });
    }

    const { submission, event } = await loadAuthorizedSubmission(
      actor,
      submissionId,
    );

    if (event.isClosed) {
      throw new AppError({
        statusCode: 409,
        code: API_ERROR_CODES.STATE_CONFLICT,
        messageAr: 'تم إغلاق هذا الحدث من قبل إدارة المركز ولا يقبل إضافة ملاحظات حالياً.',
      });
    }

    let linkedVersionNumber = input.linkedVersionNumber ?? null;
    if (linkedVersionNumber !== null) {
      const versionExists = await DocumentVersionModel.exists({
        submissionId: submission._id,
        versionNumber: linkedVersionNumber,
      });
      if (!versionExists) {
        throw new AppError({
          statusCode: 400,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          messageAr: 'رقم الإصدار المرتبط غير موجود لهذا التسليم.',
          fieldErrors: {
            linkedVersionNumber: ['رقم الإصدار المرتبط غير موجود لهذا التسليم.'],
          },
        });
      }
    } else if (submission.currentVersionNumber > 0) {
      linkedVersionNumber = submission.currentVersionNumber;
    }

    const created = await SubmissionNoteModel.create({
      submissionId: submission._id,
      eventId: event._id,
      facultyId: submission.facultyId,
      noteType: SUBMISSION_NOTE_TYPES.CONVERSATION,
      eventSummaryAr: 'إضافة ملاحظة متابعة',
      authorId: actor.objectId,
      authorRole: actor.role,
      authorJobTitleAr: actor.jobTitleAr,
      contentAr: input.contentAr,
      linkedVersionNumber,
      fromStatus: null,
      toStatus: null,
    });

    const populated = await SubmissionNoteModel.findById(created._id)
      .populate('authorId', 'fullNameAr email role jobTitleAr isActive')
      .lean<PopulatedNoteInput | null>();

    const noteDto = mapSubmissionNoteToDto(
      populated ?? (created.toObject() as unknown as PopulatedNoteInput),
    );

    await AuditService.record({
      actor: toAuditActor(actor),
      action: 'SUBMISSION_NOTE_ADDED',
      summaryAr: `تمت إضافة ملاحظة متابعة على التسليم (${event.titleAr}).`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION_NOTE,
      entityId: noteDto.id,
      facultyId: submission.facultyId,
      afterState: {
        submissionId: submission._id.toHexString(),
        linkedVersionNumber,
        contentAr: input.contentAr,
      },
      req,
    });

    await NotificationsService.notifyNoteAdded({
      submissionId: submission._id,
      eventId: event._id,
      eventTitleAr: event.titleAr,
      facultyId: submission.facultyId,
      assignedReviewerId: submission.assignedReviewerId ?? null,
      isVisibleToUnits: event.isVisibleToUnits,
      actorId: actor.id,
      actorNameAr: actor.fullNameAr,
    });

    emitSubmissionRealtimeUpdates({
      submission,
      isVisibleToUnits: event.isVisibleToUnits,
      includeDashboardInvalidation: false,
    });

    return noteDto;
  }
}
