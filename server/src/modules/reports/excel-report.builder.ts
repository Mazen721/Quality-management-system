import type { Cell, Worksheet } from 'exceljs';
import {
  EVENT_PRIORITY_LABELS_AR,
  POLYMORPHIC_ENTITY_LABELS_AR,
  SUBMISSION_STATUS_BADGE_MAP,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_TARGET_TYPE_LABELS_AR,
  USER_ROLE_LABELS_AR,
  type AuditLogDto,
  type UserRole,
} from '@qms/shared';
import {
  formatReportDate,
  formatReportDateTime,
  type AuditReportPayload,
  type SubmissionReportPayload,
} from './report-types.js';

const NAVY_HEX = 'FF122F4A';
const GOLD_HEX = 'FFC9A227';
const NAVY_DARK_HEX = 'FF0C2236';
const ZEBRA_HEX = 'FFF8FAFC';
const BORDER_HEX = 'FFCBD5E1';

function toArgb(hexColor: string): string {
  return `FF${hexColor.replace('#', '').toUpperCase()}`;
}

function styleHeaderCell(cell: Cell): void {
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: NAVY_HEX },
  };
  cell.font = {
    name: 'Cairo',
    size: 11,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  cell.alignment = {
    horizontal: 'right',
    vertical: 'middle',
    wrapText: true,
  };
  cell.border = {
    top: { style: 'thin', color: { argb: BORDER_HEX } },
    bottom: { style: 'medium', color: { argb: GOLD_HEX } },
    left: { style: 'thin', color: { argb: BORDER_HEX } },
    right: { style: 'thin', color: { argb: BORDER_HEX } },
  };
}

interface BannerOptions {
  columnCount: number;
  titleAr: string;
  metaLineAr: string;
  kpiItems: ReadonlyArray<{ label: string; value: string | number }>;
}

function styleBannerWorksheet(
  worksheet: Worksheet,
  options: BannerOptions,
): number {
  const { columnCount, titleAr, metaLineAr, kpiItems } = options;
  worksheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 5 }];

  const titleRow = worksheet.getRow(1);
  titleRow.height = 30;
  worksheet.mergeCells(1, 1, 1, columnCount);
  const titleCell = titleRow.getCell(1);
  titleCell.value = `جامعة المنصورة الأهلية — ${titleAr}`;
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: NAVY_HEX },
  };
  titleCell.font = {
    name: 'Cairo',
    size: 14,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  titleCell.alignment = { horizontal: 'right', vertical: 'middle' };

  const metaRow = worksheet.getRow(2);
  metaRow.height = 22;
  worksheet.mergeCells(2, 1, 2, columnCount);
  const metaCell = metaRow.getCell(1);
  metaCell.value = metaLineAr;
  metaCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEAF0F6' },
  };
  metaCell.font = {
    name: 'Cairo',
    size: 10,
    color: { argb: NAVY_DARK_HEX },
  };
  metaCell.alignment = { horizontal: 'right', vertical: 'middle' };

  const kpiRow = worksheet.getRow(3);
  kpiRow.height = 24;
  kpiItems.forEach((item, idx) => {
    if (idx + 1 > columnCount) return;
    const cell = kpiRow.getCell(idx + 1);
    cell.value = `${item.label}: ${item.value}`;
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFCF6E3' },
    };
    cell.font = {
      name: 'Cairo',
      size: 10,
      bold: true,
      color: { argb: NAVY_DARK_HEX },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: GOLD_HEX } },
      bottom: { style: 'thin', color: { argb: GOLD_HEX } },
      left: { style: 'thin', color: { argb: GOLD_HEX } },
      right: { style: 'thin', color: { argb: GOLD_HEX } },
    };
  });

  worksheet.getRow(4).height = 8;
  return 5;
}

function applyDataCellBorder(cell: Cell, isZebra: boolean): void {
  cell.font = {
    name: 'Cairo',
    size: 10,
    color: { argb: NAVY_DARK_HEX },
  };
  cell.alignment = {
    horizontal: 'right',
    vertical: 'middle',
    wrapText: true,
  };
  if (isZebra) {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: ZEBRA_HEX },
    };
  }
  cell.border = {
    top: { style: 'thin', color: { argb: BORDER_HEX } },
    bottom: { style: 'thin', color: { argb: BORDER_HEX } },
    left: { style: 'thin', color: { argb: BORDER_HEX } },
    right: { style: 'thin', color: { argb: BORDER_HEX } },
  };
}

export class ExcelReportBuilder {
  static async buildSubmissionsWorkbook(
    payload: SubmissionReportPayload,
  ): Promise<Buffer> {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'منصة إدارة التواصل والجودة والاعتماد الأكاديمي';
    workbook.created = payload.generatedAt;

    const worksheet = workbook.addWorksheet('تقرير التسليمات');
    const headers = [
      'الحدث المطلوب',
      'التصنيف',
      'المستوى',
      'الكلية',
      'البرنامج الأكاديمي',
      'الأولوية',
      'حالة التسليم',
      'التأخير',
      'الإصدار الحالي',
      'تاريخ الاستحقاق',
      'آخر رفع',
      ...(payload.includeReviewerColumn ? ['المراجع المسند'] : []),
    ];

    const widths = [
      30, 18, 14, 24, 24, 12, 22, 12, 14, 16, 18,
      ...(payload.includeReviewerColumn ? [22] : []),
    ];
    widths.forEach((width, idx) => {
      worksheet.getColumn(idx + 1).width = width;
    });

    const headerRowIdx = styleBannerWorksheet(worksheet, {
      columnCount: headers.length,
      titleAr: payload.titleAr,
      metaLineAr: `معايير التصفية: ${payload.filterSummaryAr} | أُعد بواسطة: ${payload.generatedByAr} | تاريخ التصدير: ${formatReportDateTime(payload.generatedAt)}`,
      kpiItems: [
        { label: 'إجمالي التسليمات', value: payload.summary.totalSlots },
        { label: 'معتمد نهائياً', value: payload.summary.finallyApprovedCount },
        { label: 'تحت المراجعة', value: payload.summary.underReviewCount },
        {
          label: 'متطلبات / تعديل',
          value:
            payload.summary.requiredCount + payload.summary.needsModificationCount,
        },
        { label: 'متأخر', value: payload.summary.overdueCount },
        { label: 'نسبة الإنجاز', value: `${payload.summary.completionRate}%` },
      ],
    });

    const headerRow = worksheet.getRow(headerRowIdx);
    headerRow.height = 28;
    headers.forEach((text, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = text;
      styleHeaderCell(cell);
    });

    payload.rows.forEach((row, index) => {
      const excelRow = worksheet.getRow(headerRowIdx + 1 + index);
      excelRow.height = 24;
      const isZebra = index % 2 === 1;
      const values = [
        row.eventTitleAr,
        row.documentCategoryAr,
        SUBMISSION_TARGET_TYPE_LABELS_AR[row.targetType],
        row.facultyNameAr,
        row.programNameAr ?? '—',
        EVENT_PRIORITY_LABELS_AR[row.priority],
        SUBMISSION_STATUS_LABELS_AR[row.status],
        row.isOverdue ? 'متأخر' : 'ضمن المدة',
        row.currentVersionNumber > 0 ? `v${row.currentVersionNumber}` : '—',
        formatReportDate(row.dueDate),
        formatReportDateTime(row.lastUploadedAt),
        ...(payload.includeReviewerColumn
          ? [row.assignedReviewerNameAr ?? 'غير مسند']
          : []),
      ];

      values.forEach((val, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        cell.value = val;
        applyDataCellBorder(cell, isZebra);
      });

      const statusCell = excelRow.getCell(7);
      const badgeSpec = SUBMISSION_STATUS_BADGE_MAP[row.status];
      statusCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: toArgb(badgeSpec.backgroundColor) },
      };
      statusCell.font = {
        name: 'Cairo',
        size: 10,
        bold: true,
        color: { argb: toArgb(badgeSpec.textColor) },
      };
      statusCell.alignment = { horizontal: 'center', vertical: 'middle' };

      if (row.isOverdue) {
        const overdueCell = excelRow.getCell(8);
        overdueCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFE4E6' },
        };
        overdueCell.font = {
          name: 'Cairo',
          size: 10,
          bold: true,
          color: { argb: 'FF881337' },
        };
      }
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  static async buildAuditLogsWorkbook(
    payload: AuditReportPayload,
  ): Promise<Buffer> {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'منصة إدارة التواصل والجودة والاعتماد الأكاديمي';
    workbook.created = payload.generatedAt;

    const worksheet = workbook.addWorksheet('سجل التدقيق');
    const headers = [
      'التاريخ والوقت',
      'المنفذ',
      'البريد الإلكتروني',
      'الدور الوظيفي',
      'المسمى الوظيفي',
      'الإجراء',
      'الملخص التوثيقي',
      'نوع الكيان',
      'معرف الكيان',
      'عنوان IP',
    ];

    const widths = [20, 22, 26, 20, 20, 24, 38, 18, 26, 16];
    widths.forEach((width, idx) => {
      worksheet.getColumn(idx + 1).width = width;
    });

    const headerRowIdx = styleBannerWorksheet(worksheet, {
      columnCount: headers.length,
      titleAr: payload.titleAr,
      metaLineAr: `معايير البحث: ${payload.filterSummaryAr} | أُعد بواسطة: ${payload.generatedByAr} | تاريخ التصدير: ${formatReportDateTime(payload.generatedAt)}`,
      kpiItems: [{ label: 'إجمالي القيود المصدرة', value: payload.rows.length }],
    });

    const headerRow = worksheet.getRow(headerRowIdx);
    headerRow.height = 28;
    headers.forEach((text, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = text;
      styleHeaderCell(cell);
    });

    payload.rows.forEach((entry: AuditLogDto, index) => {
      const excelRow = worksheet.getRow(headerRowIdx + 1 + index);
      excelRow.height = 24;
      const isZebra = index % 2 === 1;
      const roleLabel =
        entry.actorRole === 'ANONYMOUS'
          ? 'مستخدم غير مسجل'
          : USER_ROLE_LABELS_AR[entry.actorRole as UserRole] ?? entry.actorRole;

      const values = [
        formatReportDateTime(entry.createdAt),
        entry.actorNameAr,
        entry.actorEmail ?? '—',
        roleLabel,
        entry.actorJobTitleAr,
        entry.action,
        entry.summaryAr,
        POLYMORPHIC_ENTITY_LABELS_AR[entry.entityType] ?? entry.entityType,
        entry.entityId,
        entry.ipAddress,
      ];

      values.forEach((val, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        cell.value = val;
        applyDataCellBorder(cell, isZebra);
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
}
