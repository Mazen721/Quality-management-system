import type { Request, Response } from 'express';
import archiver from 'archiver';
import {
  API_ERROR_CODES,
  CHECKLIST_ITEM_KEYS,
  CHECKLIST_STATUS_LABELS_AR,
  POLYMORPHIC_ENTITY_TYPES,
  USER_ROLES,
  type ChecklistStatus,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { getStorageProviderByName } from '../../providers/storage/storage.provider.js';
import { AppError } from '../../utils/app-error.js';
import { logger } from '../../utils/logger.js';
import { toAuditActor } from '../audit/audit.service.js';
import {
  auditOutboxJob,
  enqueueOutboxJobs,
} from '../outbox/outbox.service.js';
import { buildContentDispositionAttachment } from '../reports/report-types.js';
import { ChecklistFileVersionModel } from './checklist-file-version.model.js';
import { ChecklistItemModel } from './checklist-item.model.js';
import {
  buildChecklistReportExcel,
  renderChecklistReportPdf,
  type ChecklistReportData,
  type ChecklistReportRow,
} from './checklist-report.js';
import {
  ChecklistSlotModel,
  type ChecklistSlotRaw,
} from './checklist-slot.model.js';
import {
  assertCanViewFaculty,
  computeChecklistCounts,
  ensureChecklistBootstrap,
  loadFacultyOr404,
} from './checklist.service.js';

/**
 * Extras round downloads: professional faculty report (PDF + Excel)
 * and a ZIP of every current faculty file.
 *
 * Permissions mirror the faculty page for reports (centre any faculty,
 * faculty manager own only, reviewer read-only). The ZIP is stricter —
 * centre or the faculty's own manager only, no reviewer — because it
 * bulk-exports the actual files, not just their statuses.
 */

/** Honest serverless guard: refuse absurd archives up front. */
export const CHECKLIST_ZIP_MAX_TOTAL_MB = 200;
export const CHECKLIST_ZIP_MAX_FILES = 300;

async function loadReportData(params: {
  actor: AuthenticatedActor;
  facultyId: string;
}): Promise<ChecklistReportData> {
  const faculty = await loadFacultyOr404(params.facultyId);
  assertCanViewFaculty(params.actor, faculty._id);
  await ensureChecklistBootstrap();

  const [planSlot, facultySlots, items] = await Promise.all([
    ChecklistSlotModel.findOne({
      facultyId: null,
      itemKey: CHECKLIST_ITEM_KEYS.UNIVERSITY_STRATEGIC_PLAN,
    }).lean<ChecklistSlotRaw>(),
    ChecklistSlotModel.find({ facultyId: faculty._id, isActive: true })
      .sort({ sortOrder: 1 })
      .lean<ChecklistSlotRaw[]>(),
    ChecklistItemModel.find({ facultyId: faculty._id })
      .select('itemKey deadlineAt')
      .lean<Array<{ itemKey: string; deadlineAt: Date | null }>>(),
  ]);
  const deadlineByItem = new Map(
    items.map((item) => [
      item.itemKey,
      item.deadlineAt ? new Date(item.deadlineAt) : null,
    ]),
  );

  const versionIds = [...facultySlots, ...(planSlot ? [planSlot] : [])]
    .map((slot) => slot.currentVersionId)
    .filter((id): id is NonNullable<typeof id> => Boolean(id));
  const versions = versionIds.length
    ? await ChecklistFileVersionModel.find({ _id: { $in: versionIds } })
        .select('versionNumber originalFilename createdAt')
        .lean<
          Array<{
            _id: { toHexString(): string };
            versionNumber: number;
            originalFilename: string;
            createdAt: Date;
          }>
        >()
    : [];
  const versionById = new Map(
    versions.map((version) => [version._id.toHexString(), version]),
  );

  const rows: ChecklistReportRow[] = facultySlots.map((slot) => {
    const version = slot.currentVersionId
      ? versionById.get(slot.currentVersionId.toHexString())
      : undefined;
    return {
      groupNumber: slot.groupNumber,
      itemTitleAr: slot.groupTitleAr,
      subLabelAr: slot.subKey ? slot.titleAr : null,
      status: slot.status as ChecklistStatus,
      uploadedAt: version ? new Date(version.createdAt) : null,
      originalFilename: version?.originalFilename ?? null,
      versionNumber: version?.versionNumber ?? null,
      deadlineAt: deadlineByItem.get(slot.itemKey) ?? null,
      reviewNoteAr: slot.reviewNoteAr ?? null,
    };
  });

  const planVersion = planSlot?.currentVersionId
    ? versionById.get(planSlot.currentVersionId.toHexString())
    : undefined;

  return {
    facultyId: faculty._id.toHexString(),
    facultyNameAr: faculty.nameAr,
    generatedAt: new Date(),
    generatedByAr: params.actor.fullNameAr,
    counts: computeChecklistCounts(facultySlots),
    rows,
    universityPlan: planSlot
      ? {
          uploadedAt: planVersion ? new Date(planVersion.createdAt) : null,
          originalFilename: planVersion?.originalFilename ?? null,
        }
      : null,
  };
}

async function auditDownload(params: {
  actor: AuthenticatedActor;
  req: Request;
  action: string;
  summaryAr: string;
  facultyId: string;
  afterState: Record<string, unknown>;
}): Promise<void> {
  await enqueueOutboxJobs([
    auditOutboxJob({
      actor: toAuditActor(params.actor),
      action: params.action,
      summaryAr: params.summaryAr,
      entityType: POLYMORPHIC_ENTITY_TYPES.FACULTY,
      entityId: params.facultyId,
      facultyId: params.facultyId,
      beforeState: null,
      afterState: params.afterState,
      req: params.req,
    }),
  ]);
}

/** Arabic-safe file/folder name: keep Arabic, drop path-hostile chars. */
export function sanitizeZipName(name: string): string {
  const cleaned = name
    .replace(/[/:*?<>|\\"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'ملف';
}

export class ChecklistExtrasService {
  static async downloadReportPdf(params: {
    actor: AuthenticatedActor;
    facultyId: string;
    req: Request;
    res: Response;
  }): Promise<void> {
    const data = await loadReportData(params);
    const pdf = await renderChecklistReportPdf(data);
    await auditDownload({
      actor: params.actor,
      req: params.req,
      action: 'CHECKLIST_REPORT_PDF_DOWNLOADED',
      summaryAr: `نزّل ${params.actor.fullNameAr} تقرير PDF لملف ${data.facultyNameAr} (نسبة الاعتماد ${data.counts.percentage}%).`,
      facultyId: data.facultyId,
      afterState: { percentage: data.counts.percentage, format: 'pdf' },
    });
    params.res.setHeader('Content-Type', 'application/pdf');
    params.res.setHeader('Content-Length', String(pdf.byteLength));
    params.res.setHeader('Cache-Control', 'private, no-store');
    params.res.setHeader(
      'Content-Disposition',
      buildContentDispositionAttachment(
        `تقرير ملف ${data.facultyNameAr}.pdf`,
      ),
    );
    params.res.send(pdf);
  }

  static async downloadReportExcel(params: {
    actor: AuthenticatedActor;
    facultyId: string;
    req: Request;
    res: Response;
  }): Promise<void> {
    const data = await loadReportData(params);
    const excel = await buildChecklistReportExcel(data);
    await auditDownload({
      actor: params.actor,
      req: params.req,
      action: 'CHECKLIST_REPORT_EXCEL_DOWNLOADED',
      summaryAr: `نزّل ${params.actor.fullNameAr} تقرير Excel لملف ${data.facultyNameAr} (نسبة الاعتماد ${data.counts.percentage}%).`,
      facultyId: data.facultyId,
      afterState: { percentage: data.counts.percentage, format: 'xlsx' },
    });
    params.res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    params.res.setHeader('Content-Length', String(excel.byteLength));
    params.res.setHeader('Cache-Control', 'private, no-store');
    params.res.setHeader(
      'Content-Disposition',
      buildContentDispositionAttachment(
        `تقرير ملف ${data.facultyNameAr}.xlsx`,
      ),
    );
    params.res.send(excel);
  }

  static async downloadFacultyFilesZip(params: {
    actor: AuthenticatedActor;
    facultyId: string;
    req: Request;
    res: Response;
  }): Promise<void> {
    const { actor, res } = params;
    const faculty = await loadFacultyOr404(params.facultyId);
    const isCentre = actor.role === USER_ROLES.CENTER_ADMIN;
    const isOwnFaculty =
      actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
      Boolean(actor.facultyObjectId?.equals(faculty._id));
    if (!isCentre && !isOwnFaculty) {
      throw new AppError({
        statusCode: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
        messageAr:
          'تنزيل كل ملفات الكلية متاح للمركز ومدير وحدة الجودة بالكلية نفسها بس.',
      });
    }
    await ensureChecklistBootstrap();

    const slots = await ChecklistSlotModel.find({
      facultyId: faculty._id,
      isActive: true,
      countedInPercentage: true,
    })
      .sort({ sortOrder: 1 })
      .lean<ChecklistSlotRaw[]>();
    const versionIds = slots
      .map((slot) => slot.currentVersionId)
      .filter((id): id is NonNullable<typeof id> => Boolean(id));
    const versions = versionIds.length
      ? await ChecklistFileVersionModel.find({ _id: { $in: versionIds } })
          .select(
            '+storageKey versionNumber originalFilename fileFormat byteSize storageProvider createdAt',
          )
          .lean<
            Array<{
              _id: { toHexString(): string };
              versionNumber: number;
              originalFilename: string;
              fileFormat: string;
              byteSize: number;
              storageProvider: 'LOCAL' | 'S3' | 'CLOUDINARY';
              storageKey: string;
              createdAt: Date;
            }>
          >()
      : [];
    const versionById = new Map(
      versions.map((version) => [version._id.toHexString(), version]),
    );

    const entries = slots.map((slot) => ({
      slot,
      version: slot.currentVersionId
        ? versionById.get(slot.currentVersionId.toHexString())
        : undefined,
    }));
    const filed = entries.filter((entry) => entry.version);
    const totalBytes = filed.reduce(
      (sum, entry) => sum + (entry.version?.byteSize ?? 0),
      0,
    );
    if (
      filed.length > CHECKLIST_ZIP_MAX_FILES ||
      totalBytes > CHECKLIST_ZIP_MAX_TOTAL_MB * 1024 * 1024
    ) {
      throw new AppError({
        statusCode: 413,
        code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
        messageAr: `حجم ملفات الكلية كبير على تنزيلة واحدة (الحد الأقصى ${CHECKLIST_ZIP_MAX_TOTAL_MB} ميجابايت و${CHECKLIST_ZIP_MAX_FILES} ملف)؛ نزّل الملفات الكبيرة (زي الفيديوهات) كل واحد لوحده من صفحة الكلية.`,
      });
    }

    // Verify every file is actually readable before streaming headers,
    // so a missing object is an honest Arabic error, not a broken ZIP.
    for (const entry of filed) {
      const storage = getStorageProviderByName(
        entry.version!.storageProvider,
      );
      if (!(await storage.exists(entry.version!.storageKey))) {
        throw new AppError({
          statusCode: 404,
          code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
          messageAr: `ملف «${entry.slot.groupTitleAr}» غير متاح حالياً على وحدة التخزين، فالتنزيلة وقفت عشان ما توصلكش ناقصة؛ جرّب تاني بعد شوية أو نزّل باقي الملفات من صفحة الكلية.`,
        });
      }
    }

    const manifestLines = [
      `ملفات ${faculty.nameAr} — النسخة الحالية من كل بند`,
      `تاريخ التنزيل: ${new Date().toISOString().slice(0, 10)}`,
      `عدد الملفات المرفقة: ${filed.length} من ${slots.length} بند`,
      '',
      'البند | السنة/البرنامج | الحالة | الملف',
      ...entries.map((entry) => {
        const statusAr =
          CHECKLIST_STATUS_LABELS_AR[entry.slot.status as ChecklistStatus];
        return [
          entry.slot.groupTitleAr,
          entry.slot.subKey ? entry.slot.titleAr : '—',
          statusAr,
          entry.version
            ? `${entry.version.originalFilename} (الإصدار ${entry.version.versionNumber})`
            : 'لسه ما اترفعش ملف',
        ].join(' | ');
      }),
    ];

    await auditDownload({
      actor,
      req: params.req,
      action: 'CHECKLIST_FILES_ZIP_DOWNLOADED',
      summaryAr: `نزّل ${actor.fullNameAr} كل ملفات ${faculty.nameAr} في ملف ZIP واحد (${filed.length} ملف).`,
      facultyId: faculty._id.toHexString(),
      afterState: { fileCount: filed.length, totalBytes },
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      buildContentDispositionAttachment(`ملفات ${faculty.nameAr}.zip`),
    );

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', (err: Error) => {
      logger.error('checklist zip stream failed', { error: err.message });
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.destroy(err);
      }
    });
    archive.pipe(res);

    const usedNames = new Set<string>();
    for (const entry of filed) {
      const version = entry.version!;
      const folder = sanitizeZipName(
        `${String(entry.slot.groupNumber).padStart(2, '0')} - ${entry.slot.groupTitleAr}`,
      );
      const sub = entry.slot.subKey
        ? `${sanitizeZipName(entry.slot.titleAr)} - `
        : '';
      let name = `${folder}/${sub}${sanitizeZipName(version.originalFilename)}`;
      if (usedNames.has(name)) {
        name = `${folder}/${sub}${sanitizeZipName(version.originalFilename.replace(/(\.[^.]+)$/, ` (${version.versionNumber})$1`))}`;
      }
      usedNames.add(name);
      const storage = getStorageProviderByName(version.storageProvider);
      archive.append(storage.openReadStream(version.storageKey), {
        name,
        // Videos are already compressed; storing saves serverless CPU.
        store: version.fileFormat === 'MP4',
        date: new Date(version.createdAt),
      });
    }
    archive.append(`\uFEFF${manifestLines.join('\r\n')}\r\n`, {
      name: 'قائمة الملفات.txt',
    });
    await archive.finalize();
  }
}
