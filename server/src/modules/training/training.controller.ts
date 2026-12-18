import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import {
  API_ERROR_CODES,
  trainingAttachmentFieldsSchema,
  type CreateTrainingCourseInput,
  type CreateTrainingEvaluationInput,
  type TrainingDirectUploadCompleteInput,
  type TrainingDirectUploadIntentInput,
  type TrainingListQuery,
  type UpdateTrainingCourseInput,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { AppError, formatZodIssues } from '../../utils/app-error.js';
import {
  TrainingAttachmentService,
  TrainingService,
} from './training.service.js';

export class TrainingController {
  static async list(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const query = (req.validatedQuery ?? req.query) as TrainingListQuery;
      const result = await TrainingService.listCourses(actor, query);
      sendSuccess(res, result.data, 200, result.meta);
    } catch (err) {
      next(err);
    }
  }

  static async get(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.getCourse(actor, String(req.params.courseId)),
      );
    } catch (err) {
      next(err);
    }
  }

  static async create(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.createCourse({
          actor,
          input: req.body as CreateTrainingCourseInput,
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async update(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.updateCourse({
          actor,
          courseId: String(req.params.courseId),
          input: req.body as UpdateTrainingCourseInput,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async publish(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.setCourseStatus({
          actor,
          courseId: String(req.params.courseId),
          status: 'PUBLISHED',
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async unpublish(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.setCourseStatus({
          actor,
          courseId: String(req.params.courseId),
          status: 'DRAFT',
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async remove(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.deleteCourse({
          actor,
          courseId: String(req.params.courseId),
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async evaluate(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingService.createEvaluation({
          actor,
          courseId: String(req.params.courseId),
          input: req.body as CreateTrainingEvaluationInput,
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async uploadAttachment(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const tempPath = req.file?.path;
    try {
      const actor = getAuthenticatedActor(req);
      const parsed = trainingAttachmentFieldsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError({
          statusCode: 400,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          messageAr:
            parsed.error.issues[0]?.message ?? 'بيانات المرفق غير صالحة.',
          fieldErrors: formatZodIssues(parsed.error.issues),
        });
      }
      sendSuccess(
        res,
        await TrainingAttachmentService.uploadAttachment({
          actor,
          courseId: String(req.params.courseId),
          kind: parsed.data.kind,
          file: {
            path: tempPath,
            originalname: req.file!.originalname,
          },
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    } finally {
      if (tempPath) {
        await fs.rm(tempPath, { force: true }).catch(() => undefined);
      }
    }
  }

  static async directUploadIntent(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingAttachmentService.createDirectUploadIntent({
          actor,
          courseId: String(req.params.courseId),
          input: req.body as TrainingDirectUploadIntentInput,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async directUploadComplete(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingAttachmentService.completeDirectUpload({
          actor,
          courseId: String(req.params.courseId),
          input: req.body as TrainingDirectUploadCompleteInput,
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async attachmentUrl(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingAttachmentService.getAttachmentUrl({
          actor,
          courseId: String(req.params.courseId),
          attachmentId: String(req.params.attachmentId),
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async downloadAttachment(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await TrainingAttachmentService.downloadAttachment({
        actor,
        courseId: String(req.params.courseId),
        attachmentId: String(req.params.attachmentId),
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteAttachment(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await TrainingAttachmentService.deleteAttachment({
          actor,
          courseId: String(req.params.courseId),
          attachmentId: String(req.params.attachmentId),
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }
}
