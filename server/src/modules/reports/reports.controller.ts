import type { NextFunction, Request, Response } from 'express';
import type { ReportFilterQuery } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { buildContentDispositionAttachment } from './report-types.js';
import { ReportsService } from './reports.service.js';

export async function exportSubmissionsExcelController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const filters = (req.validatedQuery ?? req.query) as ReportFilterQuery;
    const buffer = await ReportsService.exportSubmissionsExcel(actor, filters);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      buildContentDispositionAttachment('تقرير_التسليمات_الجودة.xlsx'),
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function exportSubmissionsPdfController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const filters = (req.validatedQuery ?? req.query) as ReportFilterQuery;
    const buffer = await ReportsService.exportSubmissionsPdf(actor, filters);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      buildContentDispositionAttachment('تقرير_التسليمات_الجودة.pdf'),
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}
