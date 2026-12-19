import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'puppeteer-core';
import {
  API_ERROR_CODES,
  EVENT_PRIORITY_LABELS_AR,
  POLYMORPHIC_ENTITY_LABELS_AR,
  SUBMISSION_STATUS_BADGE_MAP,
  SUBMISSION_TARGET_TYPE_LABELS_AR,
  USER_ROLE_LABELS_AR,
  type UserRole,
} from '@qms/shared';
import { AppError } from '../../utils/app-error.js';
import { logger } from '../../utils/logger.js';
import {
  escapeHtml,
  formatReportDate,
  formatReportDateTime,
  type AuditReportPayload,
  type SubmissionReportPayload,
} from './report-types.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedCairoFontCss: string | null = null;
let cachedLogoDataUrl: string | null | undefined;
let browserPromise: Promise<Browser> | null = null;

/** Embedded Cairo @font-face CSS (base64 woff2), shared by report builders. */
export function buildCairoFontFaceCss(): string {
  if (cachedCairoFontCss !== null) {
    return cachedCairoFontCss;
  }

  try {
    const cairoPkgPath = require.resolve('@fontsource/cairo/package.json');
    const filesDir = path.join(path.dirname(cairoPkgPath), 'files');
    const weights = [400, 600, 700, 800] as const;
    const subsets = ['arabic', 'latin'] as const;
    const rules: string[] = [];

    for (const weight of weights) {
      for (const subset of subsets) {
        const woff2Path = path.join(filesDir, `cairo-${subset}-${weight}-normal.woff2`);
        if (!fs.existsSync(woff2Path)) continue;
        const base64 = fs.readFileSync(woff2Path).toString('base64');
        rules.push(
          `@font-face { font-family: 'Cairo'; font-style: normal; font-weight: ${weight}; font-display: block; src: url('data:font/woff2;base64,${base64}') format('woff2'); }`,
        );
      }
    }

    cachedCairoFontCss = rules.join('\n');
  } catch {
    cachedCairoFontCss = '';
  }

  return cachedCairoFontCss;
}

/** University logo as a data URL, shared by report builders. */
export function resolveLogoDataUrl(): string | null {
  if (cachedLogoDataUrl !== undefined) {
    return cachedLogoDataUrl;
  }

  // Server-owned assets only: never reach into client/ at runtime.
  const candidatePaths = [
    {
      path: path.resolve(__dirname, '../../../assets/mnu-logo.png'),
      mime: 'image/png',
    },
    {
      path: path.resolve(__dirname, '../../../assets/mnu-logo.webp'),
      mime: 'image/webp',
    },
    {
      path: path.resolve(__dirname, '../../assets/mnu-logo.png'),
      mime: 'image/png',
    },
    {
      path: path.resolve(__dirname, '../../assets/mnu-logo.webp'),
      mime: 'image/webp',
    },
    {
      path: path.resolve(process.cwd(), 'assets/mnu-logo.png'),
      mime: 'image/png',
    },
    {
      path: path.resolve(process.cwd(), 'assets/mnu-logo.webp'),
      mime: 'image/webp',
    },
    {
      path: path.resolve(process.cwd(), 'server/assets/mnu-logo.png'),
      mime: 'image/png',
    },
    {
      path: path.resolve(process.cwd(), 'server/assets/mnu-logo.webp'),
      mime: 'image/webp',
    },
  ];

  for (const candidate of candidatePaths) {
    try {
      if (fs.existsSync(candidate.path)) {
        const bytes = fs.readFileSync(candidate.path);
        cachedLogoDataUrl = `data:${candidate.mime};base64,${bytes.toString('base64')}`;
        return cachedLogoDataUrl;
      }
    } catch {
      // Ignore unreadable candidates and check next fallback
    }
  }

  cachedLogoDataUrl = null;
  return null;
}

function findLocalDesktopBrowserExecutable(): string | undefined {
  const configuredExecutable =
    process.env.PUPPETEER_EXECUTABLE_PATH?.trim() ||
    process.env.CHROMIUM_EXECUTABLE_PATH?.trim();
  if (configuredExecutable) {
    return configuredExecutable;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          ]
        : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

async function getBrowserInstance(): Promise<Browser> {
  if (browserPromise) {
    return browserPromise;
  }

  browserPromise = (async () => {
    const [{ default: chromium }, { default: puppeteer }] = await Promise.all([
      import('@sparticuz/chromium'),
      import('puppeteer-core'),
    ]);
    let executablePath: string;
    let args: string[];

    if (process.platform === 'linux') {
      const configuredExecutable =
        process.env.PUPPETEER_EXECUTABLE_PATH?.trim() ||
        process.env.CHROMIUM_EXECUTABLE_PATH?.trim();
      const localLinux = findLocalDesktopBrowserExecutable();
      if (localLinux && (process.env.NODE_ENV !== 'production' || configuredExecutable)) {
        executablePath = localLinux;
        args = ['--no-sandbox', '--disable-setuid-sandbox'];
      } else {
        // PDF rendering needs no WebGL: skip the swiftshader payload so the
        // first (cold) extraction on small containers stays fast and small.
        chromium.setGraphicsMode = false;
        executablePath = await chromium.executablePath();
        // chromium.args targets Lambda; small containers also need the
        // /dev/shm safeguard or Chrome crashes mid-render.
        args = [...new Set([...chromium.args, '--disable-dev-shm-usage', '--disable-gpu'])];
      }
    } else {
      executablePath =
        findLocalDesktopBrowserExecutable() ?? (await chromium.executablePath());
      args = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'];
    }

    const browser = await puppeteer.launch({
      executablePath,
      args,
      headless: true,
      // Cold extraction + first launch on a free-tier container can exceed
      // puppeteer's 30s default and surface as a generic 500.
      timeout: 120_000,
    });

    browser.on('disconnected', () => {
      browserPromise = null;
    });

    return browser;
  })();

  try {
    return await browserPromise;
  } catch (err) {
    browserPromise = null;
    throw err;
  }
}

function renderPdfShell(params: {
  titleAr: string;
  filterSummaryAr: string;
  generatedByAr: string;
  generatedAt: Date;
  kpiCardsHtml: string;
  tableHeadHtml: string;
  tableBodyHtml: string;
}): string {
  const fontCss = buildCairoFontFaceCss();
  const logoDataUrl = resolveLogoDataUrl();
  const logoSlotHtml = logoDataUrl
    ? `<img src="${logoDataUrl}" alt="شعار جامعة المنصورة الأهلية" class="brand-logo" />`
    : '<div class="brand-logo-slot" aria-hidden="true"></div>';

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <style>
    ${fontCss}
    @page {
      size: A4 landscape;
      margin: 14mm 12mm 14mm 12mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Cairo', sans-serif;
      letter-spacing: 0;
      color: #0c2236;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.6;
    }
    .bidi-ltr {
      direction: ltr;
      unicode-bidi: isolate;
      display: inline-block;
      font-variant-numeric: tabular-nums;
    }
    .tabular-nums { font-variant-numeric: tabular-nums; }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      background: #122f4a;
      color: #ffffff;
      padding: 14px 18px;
      border-radius: 10px;
      border-bottom: 4px solid #c9a227;
      margin-bottom: 12px;
    }
    .header-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-logo {
      height: 56px;
      width: auto;
      object-fit: contain;
    }
    .brand-logo-slot {
      width: 56px;
      height: 56px;
      flex-shrink: 0;
    }
    .header-title {
      font-size: 16px;
      font-weight: 800;
      line-height: 1.35;
      margin: 0;
    }
    .header-sub {
      font-size: 11px;
      color: #e6c65c;
      margin: 2px 0 0;
      font-weight: 600;
    }
    .header-meta {
      text-align: end;
      font-size: 10px;
      color: rgba(255, 255, 255, 0.9);
      line-height: 1.5;
    }
    .filter-strip {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-inline-start: 4px solid #c9a227;
      border-radius: 8px;
      padding: 7px 12px;
      margin-bottom: 10px;
      font-size: 10.5px;
      color: #334155;
    }
    .kpi-grid {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
      flex-wrap: wrap;
    }
    .kpi-box {
      flex: 1 1 110px;
      border: 1px solid #e2e8f0;
      border-inline-start: 3px solid #122f4a;
      border-radius: 8px;
      padding: 7px 10px;
      background: #ffffff;
    }
    .kpi-box.gold { border-inline-start-color: #c9a227; }
    .kpi-label { font-size: 9.5px; color: #475569; font-weight: 600; }
    .kpi-value { font-size: 15px; font-weight: 800; color: #0c2236; font-variant-numeric: tabular-nums; }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #e2e8f0;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th {
      background: #122f4a;
      color: #ffffff;
      font-weight: 700;
      font-size: 10px;
      padding: 7px 8px;
      text-align: start;
      border-bottom: 2px solid #c9a227;
      white-space: nowrap;
    }
    td {
      padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
      font-size: 10px;
      color: #0c2236;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 9999px;
      font-size: 9.5px;
      font-weight: 700;
      white-space: nowrap;
      border: 1px solid #cbd5e1;
    }
    .dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      display: inline-block;
    }
    .empty-note {
      text-align: center;
      padding: 24px;
      color: #475569;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <header class="header">
    <div class="header-brand">
      ${logoSlotHtml}
      <div>
        <h1 class="header-title">${escapeHtml(params.titleAr)}</h1>
        <p class="header-sub">جامعة المنصورة الأهلية — مركز ضمان الجودة والاعتماد الأكاديمي</p>
      </div>
    </div>
    <div class="header-meta">
      <div>أُعد بواسطة: <strong>${escapeHtml(params.generatedByAr)}</strong></div>
      <div>تاريخ التصدير: <span class="bidi-ltr">${escapeHtml(formatReportDateTime(params.generatedAt))}</span></div>
    </div>
  </header>

  <div class="filter-strip">
    <strong>نطاق التقرير:</strong> ${escapeHtml(params.filterSummaryAr)}
  </div>

  <div class="kpi-grid">${params.kpiCardsHtml}</div>

  <table>
    <thead>${params.tableHeadHtml}</thead>
    <tbody>${params.tableBodyHtml}</tbody>
  </table>
</body>
</html>`;
}

async function resetBrowserInstance(): Promise<void> {
  const pending = browserPromise;
  browserPromise = null;
  if (!pending) return;
  try {
    const browser = await pending;
    await browser.close();
  } catch {
    // The browser already died or never launched; nothing to close.
  }
}

export interface HtmlPdfOptions {
  landscape?: boolean;
  footerTextAr?: string;
}

async function renderPdfOnce(
  html: string,
  options: HtmlPdfOptions = {},
): Promise<Buffer> {
  const browser = await getBrowserInstance();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const footerTextAr =
      options.footerTextAr ?? 'نظام إدارة الجودة — جامعة المنصورة الأهلية';
    const pdfUint8 = await page.pdf({
      format: 'A4',
      landscape: options.landscape ?? true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:9px;color:#64748b;padding:0 12mm;display:flex;justify-content:space-between;direction:rtl;font-family:sans-serif;"><span>${footerTextAr}</span><span>صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span></div>`,
      margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' },
    });
    return Buffer.from(pdfUint8);
  } finally {
    await page.close().catch(() => undefined);
  }
}

/**
 * HTML -> PDF through the shared Chromium (sparticuz on serverless,
 * local Chrome/Chromium in dev). One retry with a fresh browser.
 */
export async function htmlToPdfBuffer(
  html: string,
  options: HtmlPdfOptions = {},
): Promise<Buffer> {
  try {
    return await renderPdfOnce(html, options);
  } catch (firstError) {
    // A cold-start launch failure or a crashed shared browser is usually
    // transient: drop the singleton and retry once with a fresh browser
    // before surfacing an error to the user.
    logger.warn('PDF report first render attempt failed, retrying once', {
      component: 'pdf-report',
      error: firstError,
    });
    await resetBrowserInstance();
    try {
      return await renderPdfOnce(html, options);
    } catch (secondError) {
      logger.error('PDF report render retry failed', {
        component: 'pdf-report',
        error: secondError,
      });
      throw new AppError({
        statusCode: 503,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: 'تعذّر إنشاء ملف PDF حالياً، يرجى المحاولة مرة أخرى بعد قليل',
      });
    }
  }
}

export class PdfReportRenderer {
  static async renderSubmissionsPdf(
    payload: SubmissionReportPayload,
  ): Promise<Buffer> {
    const kpiCardsHtml = [
      { label: 'إجمالي التسليمات', value: payload.summary.totalSlots, gold: false },
      { label: 'معتمد نهائياً', value: payload.summary.finallyApprovedCount, gold: true },
      { label: 'تحت المراجعة', value: payload.summary.underReviewCount, gold: false },
      {
        label: 'متطلبات / تعديل',
        value: payload.summary.requiredCount + payload.summary.needsModificationCount,
        gold: false,
      },
      { label: 'متأخر', value: payload.summary.overdueCount, gold: false },
      { label: 'نسبة الإنجاز', value: `${payload.summary.completionRate}%`, gold: true },
    ]
      .map(
        (kpi) =>
          `<div class="kpi-box${kpi.gold ? ' gold' : ''}"><div class="kpi-label">${escapeHtml(kpi.label)}</div><div class="kpi-value">${escapeHtml(String(kpi.value))}</div></div>`,
      )
      .join('');

    const tableHeadHtml = `<tr>
      <th>الحدث المطلوب</th>
      <th>التصنيف</th>
      <th>المستوى</th>
      <th>الكلية / البرنامج</th>
      <th>الأولوية</th>
      <th>الحالة</th>
      <th>الإصدار</th>
      <th>الاستحقاق</th>
      ${payload.includeReviewerColumn ? '<th>المراجع</th>' : ''}
    </tr>`;

    const colSpan = payload.includeReviewerColumn ? 9 : 8;
    const tableBodyHtml =
      payload.rows.length === 0
        ? `<tr><td colspan="${colSpan}" class="empty-note">لا توجد تسليمات مطابقة لمعايير التقرير المحددة.</td></tr>`
        : payload.rows
            .map((row) => {
              const badge = SUBMISSION_STATUS_BADGE_MAP[row.status];
              const targetDisplay = row.programNameAr
                ? `${escapeHtml(row.facultyNameAr)} — ${escapeHtml(row.programNameAr)}`
                : escapeHtml(row.facultyNameAr);
              const borderStyle = badge.dashedBorder ? 'dashed' : 'solid';
              const statusHtml = `<span class="status-badge" style="background:${badge.backgroundColor};color:${badge.textColor};border-color:${badge.borderColor};border-style:${borderStyle};"><span class="dot" style="background:${badge.dotColor};"></span>${escapeHtml(badge.labelAr)}</span>`;
              const overdueHtml = row.isOverdue
                ? ' <span class="status-badge" style="background:#ffe4e6;color:#881337;border-color:#fda4af;">متأخر</span>'
                : '';
              const versionText =
                row.currentVersionNumber > 0 ? `v${row.currentVersionNumber}` : '—';

              return `<tr>
                <td><strong>${escapeHtml(row.eventTitleAr)}</strong></td>
                <td>${escapeHtml(row.documentCategoryAr)}</td>
                <td>${escapeHtml(SUBMISSION_TARGET_TYPE_LABELS_AR[row.targetType])}</td>
                <td>${targetDisplay}</td>
                <td>${escapeHtml(EVENT_PRIORITY_LABELS_AR[row.priority])}</td>
                <td>${statusHtml}${overdueHtml}</td>
                <td><span class="bidi-ltr">${escapeHtml(versionText)}</span></td>
                <td><span class="bidi-ltr">${escapeHtml(formatReportDate(row.dueDate))}</span></td>
                ${payload.includeReviewerColumn ? `<td>${escapeHtml(row.assignedReviewerNameAr ?? 'غير مسند')}</td>` : ''}
              </tr>`;
            })
            .join('');

    const html = renderPdfShell({
      titleAr: payload.titleAr,
      filterSummaryAr: payload.filterSummaryAr,
      generatedByAr: payload.generatedByAr,
      generatedAt: payload.generatedAt,
      kpiCardsHtml,
      tableHeadHtml,
      tableBodyHtml,
    });

    return htmlToPdfBuffer(html);
  }

  static async renderAuditLogsPdf(
    payload: AuditReportPayload,
  ): Promise<Buffer> {
    const kpiCardsHtml = `<div class="kpi-box gold"><div class="kpi-label">إجمالي القيود التوثيقية</div><div class="kpi-value">${payload.rows.length}</div></div>`;

    const tableHeadHtml = `<tr>
      <th>التاريخ والوقت</th>
      <th>المنفذ</th>
      <th>الدور / المسمى الوظيفي</th>
      <th>الإجراء</th>
      <th>الملخص التوثيقي</th>
      <th>الكيان</th>
      <th>عنوان <span class="bidi-ltr">IP</span></th>
    </tr>`;

    const tableBodyHtml =
      payload.rows.length === 0
        ? '<tr><td colspan="7" class="empty-note">لا توجد سجلات تدقيق مطابقة لمعايير التصفية.</td></tr>'
        : payload.rows
            .map((entry) => {
              const roleLabel =
                entry.actorRole === 'ANONYMOUS'
                  ? 'مستخدم غير مسجل'
                  : USER_ROLE_LABELS_AR[entry.actorRole as UserRole] ??
                    entry.actorRole;
              const entityLabel =
                POLYMORPHIC_ENTITY_LABELS_AR[entry.entityType] ??
                entry.entityType;

              return `<tr>
                <td><span class="bidi-ltr">${escapeHtml(formatReportDateTime(entry.createdAt))}</span></td>
                <td>
                  <div><strong>${escapeHtml(entry.actorNameAr)}</strong></div>
                  ${entry.actorEmail ? `<div class="bidi-ltr" style="color:#475569;font-size:9px;">${escapeHtml(entry.actorEmail)}</div>` : ''}
                </td>
                <td>${escapeHtml(roleLabel)} — ${escapeHtml(entry.actorJobTitleAr)}</td>
                <td><span class="bidi-ltr">${escapeHtml(entry.action)}</span></td>
                <td>${escapeHtml(entry.summaryAr)}</td>
                <td>
                  <div>${escapeHtml(entityLabel)}</div>
                  <div class="bidi-ltr" style="color:#475569;font-size:9px;">${escapeHtml(entry.entityId)}</div>
                </td>
                <td><span class="bidi-ltr">${escapeHtml(entry.ipAddress)}</span></td>
              </tr>`;
            })
            .join('');

    const html = renderPdfShell({
      titleAr: payload.titleAr,
      filterSummaryAr: payload.filterSummaryAr,
      generatedByAr: payload.generatedByAr,
      generatedAt: payload.generatedAt,
      kpiCardsHtml,
      tableHeadHtml,
      tableBodyHtml,
    });

    return htmlToPdfBuffer(html);
  }

  static async closeBrowser(): Promise<void> {
    if (!browserPromise) return;
    const browser = await browserPromise;
    browserPromise = null;
    await browser.close();
  }
}
