import {
  CHECKLIST_STATUSES,
  CHECKLIST_STATUS_LABELS_AR,
  checklistDeadlineState,
  type ChecklistCountsDto,
  type ChecklistStatus,
} from '@qms/shared';
import {
  buildCairoFontFaceCss,
  htmlToPdfBuffer,
  resolveLogoDataUrl,
} from '../reports/pdf-report.renderer.js';
import {
  escapeHtml,
  formatReportDate,
  formatReportDateTime,
} from '../reports/report-types.js';

/**
 * Professional per-faculty checklist report (extras round): the same
 * assembled data renders as a polished Arabic RTL A4 PDF (HTML through
 * the shared Chromium — correct Arabic shaping, unlike pure-JS PDF
 * libraries) and as a styled RTL Excel workbook.
 */

export interface ChecklistReportRow {
  groupNumber: number;
  itemTitleAr: string;
  /** Year / program label for sub-slots, null for single slots. */
  subLabelAr: string | null;
  status: ChecklistStatus;
  uploadedAt: Date | null;
  originalFilename: string | null;
  versionNumber: number | null;
  deadlineAt: Date | null;
  reviewNoteAr: string | null;
}

export interface ChecklistReportData {
  facultyId: string;
  facultyNameAr: string;
  generatedAt: Date;
  generatedByAr: string;
  counts: ChecklistCountsDto;
  rows: ChecklistReportRow[];
  universityPlan: {
    uploadedAt: Date | null;
    originalFilename: string | null;
  } | null;
}

const STATUS_COLORS: Record<
  ChecklistStatus,
  { bg: string; text: string; dot: string }
> = {
  [CHECKLIST_STATUSES.APPROVED]: {
    bg: '#dcfce7',
    text: '#15803d',
    dot: '#22c55e',
  },
  [CHECKLIST_STATUSES.WAITING_REVIEW]: {
    bg: '#fef3c7',
    text: '#b45309',
    dot: '#f59e0b',
  },
  [CHECKLIST_STATUSES.NEEDS_MODIFICATION]: {
    bg: '#ffe4e6',
    text: '#be123c',
    dot: '#f43f5e',
  },
  [CHECKLIST_STATUSES.MISSING]: {
    bg: '#e8edf3',
    text: '#475569',
    dot: '#94a3b8',
  },
};

function needsAction(row: ChecklistReportRow): boolean {
  return (
    row.status === CHECKLIST_STATUSES.MISSING ||
    row.status === CHECKLIST_STATUSES.NEEDS_MODIFICATION
  );
}

function deadlineCellAr(row: ChecklistReportRow, now: Date): string {
  if (!row.deadlineAt) return '—';
  const { state, daysRemaining } = checklistDeadlineState({
    deadlineAt: row.deadlineAt,
    status: row.status,
    now,
  });
  const dateAr = formatReportDate(row.deadlineAt);
  if (state === 'overdue') {
    return `${dateAr} (متأخر ${Math.abs(daysRemaining ?? 0)} يوم)`;
  }
  if (state === 'due-today') return `${dateAr} (النهارده)`;
  if (state === 'waiting-review') return `${dateAr} (مستني مراجعة المركز)`;
  if (daysRemaining !== null && daysRemaining >= 0 && state !== 'approved') {
    return `${dateAr} (باقي ${daysRemaining} يوم)`;
  }
  return dateAr;
}

function statusChipHtml(status: ChecklistStatus): string {
  const colors = STATUS_COLORS[status];
  return `<span class="chip" style="background:${colors.bg};color:${colors.text};"><span class="dot" style="background:${colors.dot};"></span>${escapeHtml(CHECKLIST_STATUS_LABELS_AR[status])}</span>`;
}

function rowHtml(row: ChecklistReportRow, now: Date): string {
  const overdue =
    checklistDeadlineState({
      deadlineAt: row.deadlineAt,
      status: row.status,
      now,
    }).state === 'overdue';
  const title = row.subLabelAr
    ? `${escapeHtml(row.itemTitleAr)}<div class="sub">${escapeHtml(row.subLabelAr)}</div>`
    : escapeHtml(row.itemTitleAr);
  return `<tr class="${needsAction(row) ? 'needs-action' : ''}">
    <td class="num">${row.groupNumber}</td>
    <td><strong>${title}</strong>${
      row.originalFilename
        ? `<div class="sub"><span dir="auto">${escapeHtml(row.originalFilename)}</span>${row.versionNumber && row.versionNumber > 1 ? ` · الإصدار ${row.versionNumber}` : ''}</div>`
        : ''
    }</td>
    <td>${statusChipHtml(row.status)}</td>
    <td class="ltr">${row.uploadedAt ? escapeHtml(formatReportDate(row.uploadedAt)) : '—'}</td>
    <td class="${overdue ? 'overdue' : ''}">${escapeHtml(deadlineCellAr(row, now))}</td>
    <td>${row.reviewNoteAr ? escapeHtml(row.reviewNoteAr) : '—'}</td>
  </tr>`;
}

export function buildChecklistReportHtml(data: ChecklistReportData): string {
  const now = data.generatedAt;
  const { counts } = data;
  const actionRows = data.rows.filter(needsAction);
  const logoDataUrl = resolveLogoDataUrl();
  const logoHtml = logoDataUrl
    ? `<img src="${logoDataUrl}" alt="شعار جامعة المنصورة الأهلية" class="logo" />`
    : '';

  const summaryCards = [
    { label: 'إجمالي البنود', value: counts.total },
    { label: 'معتمد', value: counts.approved },
    { label: 'مستني المراجعة', value: counts.waitingReview },
    { label: 'محتاج تعديل', value: counts.needsModification },
    { label: 'ناقص', value: counts.missing },
  ]
    .map(
      (card) =>
        `<div class="card"><div class="card-value">${card.value}</div><div class="card-label">${card.label}</div></div>`,
    )
    .join('');

  const actionSection =
    actionRows.length === 0
      ? `<section class="action-box done">
           <h2>المطلوب من الكلية</h2>
           <p>لا توجد بنود ناقصة أو محتاجة تعديل حالياً؛ كل البنود إما معتمدة أو مستنية مراجعة المركز.</p>
         </section>`
      : `<section class="action-box">
           <h2>المطلوب من الكلية (${actionRows.length})</h2>
           <p class="action-hint">البنود دي لسه ناقصة أو محتاجة تعديل، وهي اللي واقفة قدام رفع نسبة الاعتماد:</p>
           <table>
             <thead><tr><th>#</th><th>البند</th><th>الحالة</th><th>تاريخ الرفع</th><th>الموعد النهائي</th><th>ملاحظة المركز</th></tr></thead>
             <tbody>${actionRows.map((row) => rowHtml(row, now)).join('')}</tbody>
           </table>
         </section>`;

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<style>
  ${buildCairoFontFaceCss()}
  @page { size: A4 portrait; margin: 12mm 10mm 16mm 10mm; }
  * { box-sizing: border-box; }
  body { margin:0; font-family:'Cairo',sans-serif; color:#0c2236; font-size:11px; line-height:1.65; }
  .ltr { direction:ltr; unicode-bidi:isolate; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .header { display:flex; align-items:center; justify-content:space-between; gap:16px; background:#122f4a; color:#fff; padding:16px 20px; border-radius:12px; border-bottom:5px solid #c9a227; }
  .brand { display:flex; align-items:center; gap:14px; }
  .logo { height:64px; width:auto; object-fit:contain; background:#fff; border-radius:10px; padding:4px; }
  .uni { font-size:13px; font-weight:700; color:#e6c65c; margin:0; }
  .platform { font-size:17px; font-weight:800; margin:2px 0 0; line-height:1.4; }
  .header-meta { text-align:end; font-size:10px; color:rgba(255,255,255,.92); line-height:1.7; white-space:nowrap; }
  .title-row { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; margin:16px 2px 4px; }
  h1 { font-size:20px; font-weight:800; color:#122f4a; margin:0; }
  .subtitle { color:#475569; font-weight:600; margin:2px 0 0; }
  .big-percent { text-align:center; }
  .big-percent .value { font-size:42px; font-weight:800; color:#122f4a; line-height:1; font-variant-numeric:tabular-nums; }
  .big-percent .value small { font-size:20px; color:#c9a227; }
  .big-percent .label { font-size:10px; font-weight:700; color:#475569; }
  .progress { height:12px; background:#e6ebf2; border-radius:999px; overflow:hidden; margin:8px 2px 14px; }
  .progress > div { height:100%; background:#c9a227; border-radius:999px; }
  .cards { display:flex; gap:8px; margin-bottom:16px; }
  .card { flex:1; border:1px solid #e2e8f0; border-top:3px solid #122f4a; border-radius:10px; padding:8px 6px; text-align:center; }
  .card-value { font-size:19px; font-weight:800; color:#122f4a; font-variant-numeric:tabular-nums; line-height:1.2; }
  .card-label { font-size:9.5px; font-weight:700; color:#475569; }
  h2 { font-size:14px; font-weight:800; color:#122f4a; margin:0 0 8px; }
  .action-box { border:1.5px solid #f3b8c6; background:#fff7f8; border-radius:12px; padding:14px; margin-bottom:16px; }
  .action-box.done { border-color:#bbf7d0; background:#f0fdf4; }
  .action-box h2 { color:#be123c; }
  .action-box.done h2 { color:#15803d; }
  .action-hint { margin:0 0 10px; color:#475569; font-weight:600; }
  table { width:100%; border-collapse:collapse; border:1px solid #e2e8f0; background:#fff; }
  thead { display:table-header-group; }
  tr { break-inside:avoid; }
  th { background:#122f4a; color:#fff; font-size:10px; font-weight:700; padding:7px 8px; text-align:start; border-bottom:2px solid #c9a227; white-space:nowrap; }
  td { padding:6px 8px; border-bottom:1px solid #e2e8f0; vertical-align:middle; font-size:10.5px; }
  tbody tr:nth-child(even) { background:#f8fafc; }
  tbody tr.needs-action { background:#fff7f8; }
  .num { text-align:center; font-weight:800; color:#64748b; font-variant-numeric:tabular-nums; }
  .sub { color:#64748b; font-size:9.5px; font-weight:600; }
  .chip { display:inline-flex; align-items:center; gap:5px; padding:2px 9px; border-radius:999px; font-size:9.5px; font-weight:800; white-space:nowrap; }
  .dot { width:6px; height:6px; border-radius:50%; display:inline-block; }
  .overdue { color:#be123c; font-weight:800; }
  .plan-note { margin-top:14px; border:1px solid #e2e8f0; border-inline-start:4px solid #c9a227; border-radius:8px; padding:9px 12px; color:#334155; font-weight:600; background:#fcf6e3; }
  .signoff { margin-top:22px; display:flex; justify-content:space-between; gap:24px; color:#475569; font-weight:700; font-size:10.5px; }
  .signoff .line { border-top:1px solid #94a3b8; margin-top:34px; padding-top:6px; min-width:180px; text-align:center; }
</style>
</head>
<body>
  <header class="header">
    <div class="brand">
      ${logoHtml}
      <div>
        <p class="uni">جامعة المنصورة الأهلية</p>
        <p class="platform">منصة مركز ضمان الجودة والاعتماد الأكاديمي</p>
      </div>
    </div>
    <div class="header-meta">
      <div>تقرير ملف كلية</div>
      <div>تاريخ التقرير: <span class="ltr">${escapeHtml(formatReportDateTime(data.generatedAt))}</span></div>
      <div>أُعد بواسطة: ${escapeHtml(data.generatedByAr)}</div>
    </div>
  </header>

  <div class="title-row">
    <div>
      <h1>${escapeHtml(data.facultyNameAr)}</h1>
      <p class="subtitle">حالة بنود ملف الكلية — معتمد ${counts.approved} من ${counts.total} بند، ومرفوع ${counts.uploaded} من ${counts.total}</p>
    </div>
    <div class="big-percent">
      <div class="value">${counts.percentage}<small>%</small></div>
      <div class="label">نسبة الاعتماد</div>
    </div>
  </div>
  <div class="progress"><div style="width:${Math.min(100, Math.max(0, counts.percentage))}%"></div></div>

  <div class="cards">${summaryCards}</div>

  ${actionSection}

  <h2>كل بنود ملف الكلية (${data.rows.length})</h2>
  <table>
    <thead><tr><th>#</th><th>البند</th><th>الحالة</th><th>تاريخ الرفع</th><th>الموعد النهائي</th><th>ملاحظة المركز</th></tr></thead>
    <tbody>${data.rows.map((row) => rowHtml(row, now)).join('')}</tbody>
  </table>

  ${
    data.universityPlan
      ? `<div class="plan-note">الخطة الاستراتيجية للجامعة (من المركز، لا تدخل في النسبة): ${
          data.universityPlan.uploadedAt
            ? `مرفوعة بتاريخ <span class="ltr">${escapeHtml(formatReportDate(data.universityPlan.uploadedAt))}</span>${data.universityPlan.originalFilename ? ` — ${escapeHtml(data.universityPlan.originalFilename)}` : ''}`
            : 'لسه المركز ما رفعهاش'
        }.</div>`
      : ''
  }

  <div class="signoff">
    <div><div class="line">مدير وحدة ضمان الجودة بالكلية</div></div>
    <div><div class="line">مركز ضمان الجودة والاعتماد الأكاديمي</div></div>
  </div>
</body>
</html>`;
}

export async function renderChecklistReportPdf(
  data: ChecklistReportData,
): Promise<Buffer> {
  return htmlToPdfBuffer(buildChecklistReportHtml(data), {
    landscape: false,
    footerTextAr: `منصة مركز ضمان الجودة والاعتماد الأكاديمي — ${data.facultyNameAr}`,
  });
}

const NAVY_HEX = 'FF122F4A';
const GOLD_HEX = 'FFC9A227';
const NAVY_DARK_HEX = 'FF0C2236';
const BORDER_HEX = 'FFCBD5E1';

function toArgb(hex: string): string {
  return `FF${hex.replace('#', '').toUpperCase()}`;
}

export async function buildChecklistReportExcel(
  data: ChecklistReportData,
): Promise<Buffer> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'منصة مركز ضمان الجودة والاعتماد الأكاديمي';
  workbook.created = data.generatedAt;
  const now = data.generatedAt;
  const { counts } = data;

  const sheet = workbook.addWorksheet('تقرير ملف الكلية');
  const headers = [
    '#',
    'البند',
    'السنة / البرنامج',
    'الحالة',
    'تاريخ الرفع',
    'الموعد النهائي',
    'ملاحظة المركز',
    'اسم الملف',
  ];
  const widths = [6, 44, 24, 18, 16, 24, 36, 34];
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 6 }];
  sheet.pageSetup = {
    orientation: 'landscape',
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: '6:6',
    margins: {
      left: 0.4,
      right: 0.4,
      top: 0.5,
      bottom: 0.5,
      header: 0.3,
      footer: 0.3,
    },
  };
  sheet.headerFooter.oddFooter =
    '&C&9منصة مركز ضمان الجودة والاعتماد الأكاديمي — صفحة &P من &N';

  // Title block
  sheet.mergeCells(1, 1, 1, headers.length);
  const title = sheet.getRow(1).getCell(1);
  sheet.getRow(1).height = 32;
  title.value = `جامعة المنصورة الأهلية — منصة مركز ضمان الجودة والاعتماد الأكاديمي`;
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY_HEX } };
  title.font = { name: 'Cairo', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  title.alignment = { horizontal: 'right', vertical: 'middle' };

  sheet.mergeCells(2, 1, 2, headers.length);
  const subtitle = sheet.getRow(2).getCell(1);
  sheet.getRow(2).height = 26;
  subtitle.value = `تقرير ملف ${data.facultyNameAr} — نسبة الاعتماد ${counts.percentage}% (معتمد ${counts.approved} من ${counts.total} بند)`;
  subtitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF0F6' } };
  subtitle.font = { name: 'Cairo', size: 12, bold: true, color: { argb: NAVY_DARK_HEX } };
  subtitle.alignment = { horizontal: 'right', vertical: 'middle' };

  sheet.mergeCells(3, 1, 3, headers.length);
  const meta = sheet.getRow(3).getCell(1);
  sheet.getRow(3).height = 20;
  meta.value = `تاريخ التقرير: ${formatReportDateTime(data.generatedAt)} | أُعد بواسطة: ${data.generatedByAr}`;
  meta.font = { name: 'Cairo', size: 10, color: { argb: 'FF475569' } };
  meta.alignment = { horizontal: 'right', vertical: 'middle' };

  const summary = [
    `إجمالي البنود: ${counts.total}`,
    `معتمد: ${counts.approved}`,
    `مستني المراجعة: ${counts.waitingReview}`,
    `محتاج تعديل: ${counts.needsModification}`,
    `ناقص: ${counts.missing}`,
    `مرفوع: ${counts.uploaded}`,
    `نسبة الاعتماد: ${counts.percentage}%`,
  ];
  const summaryRow = sheet.getRow(4);
  summaryRow.height = 24;
  summary.forEach((text, index) => {
    const cell = summaryRow.getCell(index + 1);
    cell.value = text;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCF6E3' } };
    cell.font = { name: 'Cairo', size: 10, bold: true, color: { argb: NAVY_DARK_HEX } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: GOLD_HEX } },
      bottom: { style: 'thin', color: { argb: GOLD_HEX } },
      left: { style: 'thin', color: { argb: GOLD_HEX } },
      right: { style: 'thin', color: { argb: GOLD_HEX } },
    };
  });
  sheet.getRow(5).height = 8;

  const headerRow = sheet.getRow(6);
  headerRow.height = 28;
  headers.forEach((text, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = text;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY_HEX } };
    cell.font = { name: 'Cairo', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER_HEX } },
      bottom: { style: 'medium', color: { argb: GOLD_HEX } },
      left: { style: 'thin', color: { argb: BORDER_HEX } },
      right: { style: 'thin', color: { argb: BORDER_HEX } },
    };
  });

  data.rows.forEach((row, index) => {
    const excelRow = sheet.getRow(7 + index);
    excelRow.height = 26;
    const zebra = index % 2 === 1;
    const values: Array<string | number> = [
      row.groupNumber,
      row.itemTitleAr,
      row.subLabelAr ?? '—',
      CHECKLIST_STATUS_LABELS_AR[row.status],
      row.uploadedAt ? formatReportDate(row.uploadedAt) : '—',
      deadlineCellAr(row, now),
      row.reviewNoteAr ?? '—',
      row.originalFilename ?? '—',
    ];
    values.forEach((value, colIndex) => {
      const cell = excelRow.getCell(colIndex + 1);
      cell.value = value;
      cell.font = { name: 'Cairo', size: 10, color: { argb: NAVY_DARK_HEX } };
      cell.alignment = {
        horizontal: colIndex === 0 ? 'center' : 'right',
        vertical: 'middle',
        wrapText: true,
      };
      if (needsAction(row)) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7F8' } };
      } else if (zebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: BORDER_HEX } },
        bottom: { style: 'thin', color: { argb: BORDER_HEX } },
        left: { style: 'thin', color: { argb: BORDER_HEX } },
        right: { style: 'thin', color: { argb: BORDER_HEX } },
      };
    });
    const statusCell = excelRow.getCell(4);
    const colors = STATUS_COLORS[row.status];
    statusCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: toArgb(colors.bg) },
    };
    statusCell.font = {
      name: 'Cairo',
      size: 10,
      bold: true,
      color: { argb: toArgb(colors.text) },
    };
    statusCell.alignment = { horizontal: 'center', vertical: 'middle' };
    const overdue =
      checklistDeadlineState({
        deadlineAt: row.deadlineAt,
        status: row.status,
        now,
      }).state === 'overdue';
    if (overdue) {
      const deadlineCell = excelRow.getCell(6);
      deadlineCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFE4E6' },
      };
      deadlineCell.font = {
        name: 'Cairo',
        size: 10,
        bold: true,
        color: { argb: 'FFBE123C' },
      };
    }
  });

  sheet.autoFilter = {
    from: { row: 6, column: 1 },
    to: { row: 6 + data.rows.length, column: headers.length },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
