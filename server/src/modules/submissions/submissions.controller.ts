import type { NextFunction, Request, Response } from 'express';
import {
  type AssignReviewerInput,
  type CreateSubmissionNoteInput,
  type SubmissionListQuery,
  type TransitionSubmissionStatusInput,
  type UploadVersionMetadataInput,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { NotesService } from '../notes/notes.service.js';
import { SubmissionsUploadService } from './submissions-upload.service.js';
import { SubmissionsWorkflowService } from './submissions-workflow.service.js';

export class SubmissionsController {
  static async list(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const query = req.validatedQuery as SubmissionListQuery;
      const result = await SubmissionsWorkflowService.listSubmissions(
        actor,
        query,
      );
      sendSuccess(res, result.items, 200, result.meta);
    } catch (err) {
      next(err);
    }
  }

  static async getById(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const detail = await SubmissionsWorkflowService.getSubmissionDetail(
        actor,
        String(req.params.id),
      );
      sendSuccess(res, detail);
    } catch (err) {
      next(err);
    }
  }

  static async uploadVersion(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const detail = await SubmissionsUploadService.uploadVersion({
        actor,
        submissionId: String(req.params.id),
        file: req.file!,
        metadata: req.body as UploadVersionMetadataInput,
        req,
      });
      sendSuccess(res, detail, 201);
    } catch (err) {
      next(err);
    }
  }

  static async downloadVersion(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const versionNumber = Number(req.params.versionNumber);
      const disposition =
        req.query.disposition === 'inline' ? 'inline' : 'attachment';

      await SubmissionsUploadService.streamVersionDownload({
        actor,
        submissionId: String(req.params.id),
        versionNumber,
        disposition,
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async assignReviewer(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const detail = await SubmissionsWorkflowService.assignReviewer(
        actor,
        String(req.params.id),
        req.body as AssignReviewerInput,
        req,
      );
      sendSuccess(res, detail);
    } catch (err) {
      next(err);
    }
  }

  static async transitionStatus(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const detail = await SubmissionsWorkflowService.transitionStatus(
        actor,
        String(req.params.id),
        req.body as TransitionSubmissionStatusInput,
        req,
      );
      sendSuccess(res, detail);
    } catch (err) {
      next(err);
    }
  }

  static async addNote(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const note = await NotesService.createConversationNote(
        actor,
        String(req.params.id),
        req.body as CreateSubmissionNoteInput,
        req,
      );
      sendSuccess(res, note, 201);
    } catch (err) {
      next(err);
    }
  }
}
