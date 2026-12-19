import fs from 'node:fs/promises';
import type { NextFunction, Request, Response } from 'express';
import {
  checklistUploadFieldsSchema,
  type AddChecklistItemInput,
  type ChecklistDirectUploadCompleteInput,
  type ChecklistDirectUploadIntentInput,
  type ChecklistItemScopeInput,
  type RenameChecklistItemInput,
  type SetChecklistItemDeadlineInput,
  type RequestModificationInput,
} from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { AppError, formatZodIssues } from '../../utils/app-error.js';
import { API_ERROR_CODES } from '@qms/shared';
import { ChecklistExtrasService } from './checklist-extras.service.js';
import { ChecklistService } from './checklist.service.js';

export class ChecklistController {
  static async home(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(res, await ChecklistService.getHome(actor));
    } catch (err) {
      next(err);
    }
  }

  static async facultyPage(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.getFacultyPage(
          actor,
          String(req.params.facultyId),
        ),
      );
    } catch (err) {
      next(err);
    }
  }

  static async upload(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const tempPath = req.file?.path;
    try {
      const actor = getAuthenticatedActor(req);
      const parsed = checklistUploadFieldsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError({
          statusCode: 400,
          code: API_ERROR_CODES.VALIDATION_ERROR,
          messageAr:
            parsed.error.issues[0]?.message ?? 'البيانات المدخلة غير صالحة.',
          fieldErrors: formatZodIssues(parsed.error.issues),
        });
      }
      const dto = await ChecklistService.uploadToSlot({
        actor,
        slotId: String(req.params.slotId),
        file: {
          path: tempPath,
          originalname: req.file!.originalname,
        },
        noteAr: parsed.data.noteAr ?? null,
        req,
      });
      sendSuccess(res, dto, 201);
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
        await ChecklistService.createDirectUploadIntent({
          actor,
          slotId: String(req.params.slotId),
          input: req.body as ChecklistDirectUploadIntentInput,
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
        await ChecklistService.completeDirectUpload({
          actor,
          slotId: String(req.params.slotId),
          input: req.body as ChecklistDirectUploadCompleteInput,
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async approve(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.approveSlot({
          actor,
          slotId: String(req.params.slotId),
          expectedVersionId:
            (res.locals['expectedVersionId'] as string | undefined) ?? null,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async requestModification(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const body = req.body as RequestModificationInput;
      sendSuccess(
        res,
        await ChecklistService.requestModification({
          actor,
          slotId: String(req.params.slotId),
          noteAr: body.noteAr,
          expectedVersionId:
            (res.locals['expectedVersionId'] as string | undefined) ?? null,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async versions(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.listVersions(actor, String(req.params.slotId)),
      );
    } catch (err) {
      next(err);
    }
  }

  static async fileUrl(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.getFileUrl({
          actor,
          slotId: String(req.params.slotId),
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async download(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await ChecklistService.downloadCurrentFile({
        actor,
        slotId: String(req.params.slotId),
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async versionFileUrl(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.getVersionFileUrl({
          actor,
          slotId: String(req.params.slotId),
          versionNumber: Number(req.params.versionNumber),
        }),
      );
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
      await ChecklistService.downloadVersionFile({
        actor,
        slotId: String(req.params.slotId),
        versionNumber: Number(req.params.versionNumber),
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async addItem(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      sendSuccess(
        res,
        await ChecklistService.addItem({
          actor,
          facultyId: String(req.params.facultyId),
          input: req.body as AddChecklistItemInput,
          req,
        }),
        201,
      );
    } catch (err) {
      next(err);
    }
  }

  static async renameItem(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const body = req.body as RenameChecklistItemInput;
      sendSuccess(
        res,
        await ChecklistService.renameItem({
          actor,
          itemId: String(req.params.itemId),
          titleAr: body.titleAr,
          scope: body.scope,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async removeItem(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const body = req.body as ChecklistItemScopeInput;
      sendSuccess(
        res,
        await ChecklistService.removeItem({
          actor,
          itemId: String(req.params.itemId),
          scope: body.scope,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async restoreItem(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const body = req.body as ChecklistItemScopeInput;
      sendSuccess(
        res,
        await ChecklistService.restoreItem({
          actor,
          itemId: String(req.params.itemId),
          scope: body.scope,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async setItemDeadline(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      const body = req.body as SetChecklistItemDeadlineInput;
      sendSuccess(
        res,
        await ChecklistService.setItemDeadline({
          actor,
          itemId: String(req.params.itemId),
          deadlineAt: body.deadlineAt,
          scope: body.scope,
          req,
        }),
      );
    } catch (err) {
      next(err);
    }
  }

  static async reportPdf(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await ChecklistExtrasService.downloadReportPdf({
        actor,
        facultyId: String(req.params.facultyId),
        req,
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async reportExcel(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await ChecklistExtrasService.downloadReportExcel({
        actor,
        facultyId: String(req.params.facultyId),
        req,
        res,
      });
    } catch (err) {
      next(err);
    }
  }

  static async filesZip(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const actor = getAuthenticatedActor(req);
      await ChecklistExtrasService.downloadFacultyFilesZip({
        actor,
        facultyId: String(req.params.facultyId),
        req,
        res,
      });
    } catch (err) {
      next(err);
    }
  }
}
