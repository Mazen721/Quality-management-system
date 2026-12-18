import type { NextFunction, Request, Response } from 'express';
import type { AuditExportFormatParam, AuditLogListQuery } from '@qms/shared';
import { getAuthenticatedActor } from '../../middlewares/rbac.middleware.js';
import { sendSuccess } from '../../utils/api-response.js';
import { buildContentDispositionAttachment } from '../reports/report-types.js';
import { AuditService } from './audit.service.js';

export async function listAuditLogsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = (req.validatedQuery ?? req.query) as AuditLogListQuery;
    const { items, meta } = await AuditService.listAuditLogs(query);
    sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getAuditLogController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const entry = await AuditService.getAuditLog(req.params.id as string);
    sendSuccess(res, entry, 200);
  } catch (err) {
    next(err);
  }
}

export async function exportAuditLogsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const actor = getAuthenticatedActor(req);
    const { format } = req.params as AuditExportFormatParam;
    const query = (req.validatedQuery ?? req.query) as AuditLogListQuery;
    const buffer = await AuditService.exportAuditLogs(actor, query, format);

    if (format === 'excel') {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionAttachment('سجل_التدقيق_المؤسسي.xlsx'),
      );
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionAttachment('سجل_التدقيق_المؤسسي.pdf'),
      );
    }

    res.send(buffer);
  } catch (err) {
    next(err);
  }
}
