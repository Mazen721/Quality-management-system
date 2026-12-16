import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_NOTE_TYPES,
  SUBMISSION_STATUSES,
  USER_ROLES,
  validateUploadEligibility,
  type SubmissionDetailDto,
  type UploadVersionMetadataInput,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { validateUploadedFileBuffer } from '../../providers/storage/file-validator.js';
import { getStorageProvider } from '../../providers/storage/storage.provider.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SubmissionNoteModel } from '../notes/submission-note.model.js';
import { UserModel } from '../users/user.model.js';
import { DocumentVersionModel } from './document-version.model.js';
import {
  emitSubmissionRealtimeUpdates,
  loadAuthorizedSubmission,
  mapErrorCodeToStatus,
  toSubmissionActor,
  toSubmissionSnapshot,
} from './submission.mapper.js';
import { SubmissionModel, type SubmissionRaw } from './submission.model.js';
import { SubmissionsWorkflowService } from './submissions-workflow.service.js';

function normalizeUploadedFilename(rawFilename: string): string {
  const trimmed = rawFilename.trim();
  if (!trimmed) {
    return 'document';
  }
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

export class SubmissionsUploadService {
  static async uploadVersion(params: {
    actor: AuthenticatedActor;
    submissionId: string;
    file: Express.Multer.File;
    metadata: UploadVersionMetadataInput;
    req: Request;
  }): Promise<SubmissionDetailDto> {
    const { actor, submissionId, file, metadata, req } = params;
    const { submission, event } = await loadAuthorizedSubmission(
      actor,
      submissionId,
    );

    const eligibility = validateUploadEligibility({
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

    const originalFilename = normalizeUploadedFilename(file.originalname);
    const validatedFile = await validateUploadedFileBuffer({
      buffer: file.buffer,
      originalFilename,
      allowedFormats: event.allowedFormats,
      maxFileSizeMb: event.maxFileSizeMb,
    });

    const nextVersionNumber = submission.currentVersionNumber + 1;
    const year = new Date().getUTCFullYear();
    const storageKey = `${year}/${event._id.toHexString()}/${submission._id.toHexString()}/v${nextVersionNumber}_${randomUUID()}.${validatedFile.extension}`;

    const storageProvider = getStorageProvider();
    const putResult = await storageProvider.putBuffer(storageKey, file.buffer);

    try {
      const docVersion = await DocumentVersionModel.create({
        submissionId: submission._id,
        eventId: event._id,
        facultyId: submission.facultyId,
        versionNumber: nextVersionNumber,
        originalFilename,
        fileFormat: validatedFile.fileFormat,
        mimeType: validatedFile.mimeType,
        byteSize: putResult.byteSize,
        sha256Checksum: putResult.sha256Checksum,
        storageProvider: storageProvider.providerName,
        storageKey: putResult.storageKey ?? storageKey,
        uploadNoteAr: metadata.uploadNoteAr ?? null,
        uploadedById: actor.objectId,
      });
      const createdVersionId = docVersion._id.toHexString();

      // Reviewer continuity (owner decision 2026-12-02, amending FR-028):
      // when a revised version is uploaded after «بحاجة لتعديل» or «مرفوض»,
      // the SAME reviewer keeps the submission automatically and it returns
      // straight to his queue as UNDER_REVIEW — no Centre re-routing step.
      // Only when that reviewer is no longer active does the submission
      // fall back to the Centre routing queue, visibly flagged as requiring
      // reassignment instead of silently blending into fresh uploads.
      const isRevisionAfterReview =
        nextVersionNumber >= 2 &&
        (submission.status === SUBMISSION_STATUSES.NEEDS_MODIFICATION ||
          submission.status === SUBMISSION_STATUSES.REJECTED);
      const priorReviewerId =
        submission.assignedReviewerId ?? submission.previousReviewerId ?? null;

      let continuingReviewerId: typeof priorReviewerId = null;
      if (isRevisionAfterReview && priorReviewerId) {
        const priorReviewer = await UserModel.findOne({
          _id: priorReviewerId,
          role: USER_ROLES.REVIEWER,
          isActive: true,
        })
          .select('_id')
          .lean();
        if (priorReviewer) {
          continuingReviewerId = priorReviewerId;
        }
      }

      const updateFields: Record<string, unknown> = {
        status: continuingReviewerId
          ? SUBMISSION_STATUSES.UNDER_REVIEW
          : SUBMISSION_STATUSES.UPLOADED_READY,
        currentVersionNumber: nextVersionNumber,
        currentVersionId: docVersion._id,
        lastUploadedAt: new Date(),
        requiresReviewerReassignment:
          isRevisionAfterReview && priorReviewerId !== null && !continuingReviewerId,
      };

      if (nextVersionNumber >= 2) {
        updateFields.previousReviewerId = priorReviewerId;
        updateFields.assignedReviewerId = continuingReviewerId;
      }

      const updated = await SubmissionModel.findOneAndUpdate(
        {
          _id: submission._id,
          currentVersionNumber: submission.currentVersionNumber,
          status: submission.status,
          __v: submission.__v,
        },
        {
          $set: updateFields,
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

      const eventSummaryAr =
        nextVersionNumber === 1
          ? 'رفع الإصدار الأول v1'
          : `رفع الإصدار المعدل v${nextVersionNumber}`;

      await SubmissionNoteModel.create({
        submissionId: submission._id,
        eventId: event._id,
        facultyId: submission.facultyId,
        noteType: SUBMISSION_NOTE_TYPES.UPLOAD_NOTE,
        eventSummaryAr,
        authorId: actor.objectId,
        authorRole: actor.role,
        authorJobTitleAr: actor.jobTitleAr,
        contentAr: metadata.uploadNoteAr ?? null,
        linkedVersionNumber: nextVersionNumber,
        fromStatus: submission.status,
        toStatus: updated.status,
      });

      await AuditService.record({
        actor: toAuditActor(actor),
        action: 'SUBMISSION_VERSION_UPLOADED',
        summaryAr: `${eventSummaryAr} للوثيقة (${event.titleAr}).`,
        entityType: POLYMORPHIC_ENTITY_TYPES.DOCUMENT_VERSION,
        entityId: createdVersionId,
        facultyId: submission.facultyId,
        beforeState: {
          status: submission.status,
          currentVersionNumber: submission.currentVersionNumber,
          assignedReviewerId:
            submission.assignedReviewerId?.toHexString() ?? null,
        },
        afterState: {
          status: updated.status,
          currentVersionNumber: nextVersionNumber,
          fileFormat: validatedFile.fileFormat,
          byteSize: putResult.byteSize,
          sha256Checksum: putResult.sha256Checksum,
          assignedReviewerId: updated.assignedReviewerId
            ? updated.assignedReviewerId.toHexString()
            : null,
        },
        req,
      });

      const detail = await SubmissionsWorkflowService.getSubmissionDetail(
        actor,
        submissionId,
      );

      // The upload is already committed; notification dispatch must not
      // delay or fail the response (same rule as assignment/transitions).
      void NotificationsService.notifyVersionUploaded({
        submissionId: submission._id,
        eventId: event._id,
        eventTitleAr: event.titleAr,
        versionNumber: nextVersionNumber,
        facultyNameAr: detail.facultyNameAr,
        isVisibleToUnits: event.isVisibleToUnits,
        continuingReviewerId: continuingReviewerId
          ? continuingReviewerId.toHexString()
          : null,
      }).catch((err: unknown) => {
        console.error('[notifications] version-uploaded dispatch failed', err);
      });

      emitSubmissionRealtimeUpdates({
        submission: updated,
        isVisibleToUnits: event.isVisibleToUnits,
        includeDashboardInvalidation: true,
      });

      return detail;
    } catch (err) {
      await storageProvider.deleteObject(storageKey).catch(() => undefined);
      throw err;
    }
  }

  static async streamVersionDownload(params: {
    actor: AuthenticatedActor;
    submissionId: string;
    versionNumber: number;
    disposition: 'inline' | 'attachment';
    res: Response;
  }): Promise<void> {
    const { actor, submissionId, versionNumber, disposition, res } = params;
    const { submission } = await loadAuthorizedSubmission(actor, submissionId);

    const docVersion = await DocumentVersionModel.findOne({
      submissionId: submission._id,
      versionNumber,
    })
      .select('+storageKey')
      .lean();

    if (!docVersion) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'إصدار الوثيقة المطلوب غير موجود.',
      });
    }

    const storageProvider = getStorageProvider();
    const exists = await storageProvider.exists(docVersion.storageKey);
    if (!exists) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'ملف الإصدار غير متاح على وحدة التخزين.',
      });
    }

    const ext = docVersion.fileFormat.toLowerCase();
    const asciiFallback =
      docVersion.originalFilename
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\;]/g, '_') || `version_${docVersion.versionNumber}.${ext}`;

    res.setHeader('Content-Type', docVersion.mimeType);
    res.setHeader('Content-Length', String(docVersion.byteSize));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(docVersion.originalFilename)}`,
    );

    const stream = storageProvider.openReadStream(docVersion.storageKey);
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
