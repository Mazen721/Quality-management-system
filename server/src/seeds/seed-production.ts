/**
 * Production-like demo seed for the Quality & Accreditation Communication Platform.
 *
 * Builds a believable "system has been live at Mansoura National University for
 * ~3 months" dataset: 8 faculties, 19 programs, 16 users, 14 document events
 * and ~120 submissions with full journeys (real uploaded files on disk,
 * versions, review timelines, notifications and an audit trail) spread over
 * the last ~92 days, including a live review backlog and overdue items.
 *
 * ⚠️ DESTRUCTIVE: wipes all platform collections and the seeded storage files,
 * then rebuilds from scratch. Run ONLY against a demo database:
 *
 *   npm run seed:production --workspace=server
 *
 * All seeded accounts share the password from SEED_DEFAULT_PASSWORD.
 * Must be run through tsx from source (font assets are resolved relative to
 * this file). Refuses to run when NODE_ENV=production unless
 * ALLOW_PRODUCTION_SEED=true is set explicitly.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose, { Types } from 'mongoose';
import {
  ALLOWED_FILE_FORMATS,
  EMAIL_DELIVERY_STATUSES,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  NOTIFICATION_TYPES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_NOTE_TYPES,
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABELS_AR,
  SUBMISSION_TARGET_TYPES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  type AllowedFileFormat,
  type EventPriority,
  type EventScope,
  type SubmissionStatus,
} from '@qms/shared';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import { EventModel } from '../modules/events/event.model.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { SubmissionNoteModel } from '../modules/notes/submission-note.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { DocumentVersionModel } from '../modules/submissions/document-version.model.js';
import { SubmissionModel } from '../modules/submissions/submission.model.js';
import { UserModel } from '../modules/users/user.model.js';
import {
  LocalDiskStorageProvider,
  resolveLocalStorageDir,
} from '../providers/storage/local-disk.provider.js';
import { resolveSeedPassword, seedInstitutionalData } from './seed.js';

/* ------------------------------------------------------------------ */
/* Deterministic RNG + date helpers                                    */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260901);
const randInt = (min: number, max: number): number =>
  min + Math.floor(rand() * (max - min + 1));
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)] as T;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const now = new Date();

/** Date `days` days before today at a plausible working hour. */
function daysAgo(days: number, hour = 10): Date {
  const d = new Date(now.getTime() - days * DAY_MS);
  d.setHours(hour, randInt(0, 59), randInt(0, 59), 0);
  return d;
}

/** Date in `days` days from today (negative = past) at end of working day. */
function daysFromNow(days: number): Date {
  const d = new Date(now.getTime() + days * DAY_MS);
  d.setHours(14, 0, 0, 0);
  return d;
}

const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

function formatDateAr(d: Date): string {
  return `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
}

/* ------------------------------------------------------------------ */
/* Arabic shaping (presentation forms) + mini-bidi for PDF rendering   */
/* ------------------------------------------------------------------ */

type LetterForms = [isolated: number, final?: number, initial?: number, medial?: number];

const LETTER_FORMS = new Map<number, LetterForms>([
  [0x0621, [0xfe80]],
  [0x0622, [0xfe81, 0xfe82]],
  [0x0623, [0xfe83, 0xfe84]],
  [0x0624, [0xfe85, 0xfe86]],
  [0x0625, [0xfe87, 0xfe88]],
  [0x0626, [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c]],
  [0x0627, [0xfe8d, 0xfe8e]],
  [0x0628, [0xfe8f, 0xfe90, 0xfe91, 0xfe92]],
  [0x0629, [0xfe93, 0xfe94]],
  [0x062a, [0xfe95, 0xfe96, 0xfe97, 0xfe98]],
  [0x062b, [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c]],
  [0x062c, [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0]],
  [0x062d, [0xfea1, 0xfea2, 0xfea3, 0xfea4]],
  [0x062e, [0xfea5, 0xfea6, 0xfea7, 0xfea8]],
  [0x062f, [0xfea9, 0xfeaa]],
  [0x0630, [0xfeab, 0xfeac]],
  [0x0631, [0xfead, 0xfeae]],
  [0x0632, [0xfeaf, 0xfeb0]],
  [0x0633, [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4]],
  [0x0634, [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8]],
  [0x0635, [0xfeb9, 0xfeba, 0xfebb, 0xfebc]],
  [0x0636, [0xfebd, 0xfebe, 0xfebf, 0xfec0]],
  [0x0637, [0xfec1, 0xfec2, 0xfec3, 0xfec4]],
  [0x0638, [0xfec5, 0xfec6, 0xfec7, 0xfec8]],
  [0x0639, [0xfec9, 0xfeca, 0xfecb, 0xfecc]],
  [0x063a, [0xfecd, 0xfece, 0xfecf, 0xfed0]],
  [0x0641, [0xfed1, 0xfed2, 0xfed3, 0xfed4]],
  [0x0642, [0xfed5, 0xfed6, 0xfed7, 0xfed8]],
  [0x0643, [0xfed9, 0xfeda, 0xfedb, 0xfedc]],
  [0x0644, [0xfedd, 0xfede, 0xfedf, 0xfee0]],
  [0x0645, [0xfee1, 0xfee2, 0xfee3, 0xfee4]],
  [0x0646, [0xfee5, 0xfee6, 0xfee7, 0xfee8]],
  [0x0647, [0xfee9, 0xfeea, 0xfeeb, 0xfeec]],
  [0x0648, [0xfeed, 0xfeee]],
  [0x0649, [0xfeef, 0xfef0]],
  [0x064a, [0xfef1, 0xfef2, 0xfef3, 0xfef4]],
]);

/** Letters that join to the previous letter but never to the next one. */
const RIGHT_JOINING_ONLY = new Set([
  0x0622, 0x0623, 0x0624, 0x0625, 0x0627, 0x0629, 0x062f, 0x0630, 0x0631,
  0x0632, 0x0648, 0x0649, 0x0621,
]);

/** Lam-Alef ligatures: [alef variant cp] -> [isolated, final]. */
const LAM_ALEF = new Map<number, [number, number]>([
  [0x0627, [0xfefb, 0xfefc]],
  [0x0623, [0xfef7, 0xfef8]],
  [0x0625, [0xfef9, 0xfefa]],
  [0x0622, [0xfef5, 0xfef6]],
]);

const isArabicLetter = (cp: number): boolean => LETTER_FORMS.has(cp) || cp === 0x0640;
const isDiacritic = (cp: number): boolean => cp >= 0x064b && cp <= 0x0652;

interface ShapedGlyph {
  /** Codepoint fed to the font cmap (presentation form or plain char). */
  cp: number;
  /** Logical text this glyph represents (for the PDF ToUnicode map). */
  logical: string;
}

/** Shape one Arabic word (logical order) into visual-order presentation glyphs. */
function shapeArabicWord(word: string): ShapedGlyph[] {
  const chars = [...word];
  const cps = chars.map((c) => c.codePointAt(0) as number);

  // Split leading / trailing neutrals (punctuation) from the letter core.
  let start = 0;
  let end = cps.length;
  const isCore = (cp: number) => isArabicLetter(cp) || isDiacritic(cp);
  while (start < end && !isCore(cps[start] as number)) start += 1;
  while (end > start && !isCore(cps[end - 1] as number)) end -= 1;
  const leading = cps.slice(0, start).map((cp) => ({ cp, logical: String.fromCodePoint(cp) }));
  const trailing = cps.slice(end).map((cp) => ({ cp, logical: String.fromCodePoint(cp) }));
  const core = cps.slice(start, end);
  const coreChars = chars.slice(start, end);

  // Group letters with their diacritics.
  const units: number[][] = [];
  for (let i = 0; i < core.length; i += 1) {
    const cp = core[i] as number;
    if (isDiacritic(cp) && units.length > 0) {
      (units[units.length - 1] as number[]).push(cp);
    } else {
      units.push([cp]);
    }
  }

  const shaped: ShapedGlyph[] = [];
  let prevJoinsForward = false;
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i] as number[];
    const base = unit[0] as number;

    // Lam-Alef ligature.
    if (base === 0x0644 && i + 1 < units.length) {
      const nextBase = (units[i + 1] as number[])[0] as number;
      const lig = LAM_ALEF.get(nextBase);
      if (lig) {
        const form = prevJoinsForward ? lig[1] : lig[0];
        shaped.push({
          cp: form,
          logical: `${String.fromCodePoint(0x0644)}${String.fromCodePoint(nextBase)}`,
        });
        prevJoinsForward = false; // Alef variants never join forward.
        i += 1;
        continue;
      }
    }

    const forms = LETTER_FORMS.get(base);
    if (!forms) {
      shaped.push({ cp: base, logical: coreChars[i] as string });
      prevJoinsForward = base === 0x0640;
      continue;
    }
    const joinsForward = !RIGHT_JOINING_ONLY.has(base);
    const nextBase = i + 1 < units.length ? ((units[i + 1] as number[])[0] as number) : null;
    const nextJoinsBack = nextBase !== null && (isArabicLetter(nextBase) || nextBase === 0x0640);
    const connectsPrev = prevJoinsForward;
    const connectsNext = joinsForward && nextJoinsBack;

    let formCp: number;
    if (connectsPrev && connectsNext) formCp = forms[3] ?? forms[1] ?? forms[0];
    else if (connectsPrev) formCp = forms[1] ?? forms[0];
    else if (connectsNext) formCp = forms[2] ?? forms[0];
    else formCp = forms[0];

    shaped.push({ cp: formCp, logical: String.fromCodePoint(base) });
    for (const extra of unit.slice(1)) {
      shaped.push({ cp: extra, logical: String.fromCodePoint(extra) });
    }
    prevJoinsForward = joinsForward;
  }

  // Visual order: leading neutrals stay at the (visual) start, core reverses,
  // trailing neutrals end up at the (visual) end.
  return [...leading, ...shaped.reverse(), ...trailing];
}

const ARABIC_CHAR_RE = /[\u0621-\u0640\u064a-\u0652]/;

/** Shape a full RTL line (logical text) into visual-order glyphs. */
function shapeLine(rawText: string): ShapedGlyph[] {
  // Normalize dash variants the subset font does not carry to plain hyphens.
  const text = rawText.replace(/[\u2010-\u2015\u2212]/g, '-');
  const tokens = text.split(/(\s+)/).filter((t) => t.length > 0);
  const out: ShapedGlyph[] = [];
  for (const token of [...tokens].reverse()) {
    if (/^\s+$/.test(token)) {
      out.push({ cp: 0x20, logical: ' ' });
    } else if (ARABIC_CHAR_RE.test(token)) {
      out.push(...shapeArabicWord(token));
    } else {
      for (const ch of token) {
        out.push({ cp: ch.codePointAt(0) as number, logical: ch });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Minimal PDF generator with an embedded Arabic font                  */
/* ------------------------------------------------------------------ */

interface GlyphData {
  unitsPerEm: number;
  glyphs: Record<string, [gid: number, advance: number]>;
}

const glyphData = JSON.parse(
  readFileSync(new URL('./assets/arabic-glyphs.json', import.meta.url), 'utf8'),
) as GlyphData;
const arabicFontBuffer = readFileSync(
  new URL('./assets/arabic-regular.ttf', import.meta.url),
);

function glyphOf(cp: number): [gid: number, advance: number] {
  // The subset font has no em/en dashes and no '?': fall back to the hyphen
  // glyph (present) instead of .notdef so text never renders as boxes.
  return glyphData.glyphs[String(cp)] ?? glyphData.glyphs['45'] ?? [0, 322];
}

function shapedWidth(glyphs: ShapedGlyph[], fontSize: number): number {
  const sum = glyphs.reduce((acc, g) => acc + glyphOf(g.cp)[1], 0);
  return (sum / glyphData.unitsPerEm) * fontSize;
}

function textWidth(text: string, fontSize: number): number {
  return shapedWidth(shapeLine(text), fontSize);
}

interface PdfLine {
  glyphs: ShapedGlyph[];
  fontSize: number;
  x: number;
  y: number;
  color: [number, number, number];
}

class PdfBuilder {
  private lines: PdfLine[] = [];
  private rects: { x: number; y: number; w: number; h: number; color: [number, number, number] }[] = [];
  private usedGlyphs = new Map<number, string>(); // gid -> logical text

  rect(x: number, y: number, w: number, h: number, color: [number, number, number]): void {
    this.rects.push({ x, y, w, h, color });
  }

  /** Draw an RTL line right-aligned so its right edge sits at `rightX`. */
  textRight(text: string, rightX: number, y: number, fontSize: number, color: [number, number, number]): void {
    const glyphs = shapeLine(text);
    const w = shapedWidth(glyphs, fontSize);
    this.lines.push({ glyphs, fontSize, x: rightX - w, y, color });
  }

  textCenter(text: string, pageWidth: number, y: number, fontSize: number, color: [number, number, number]): void {
    const glyphs = shapeLine(text);
    const w = shapedWidth(glyphs, fontSize);
    this.lines.push({ glyphs, fontSize, x: (pageWidth - w) / 2, y, color });
  }

  /** Wrap and draw an RTL paragraph; returns the y after the last line. */
  paragraph(
    text: string,
    rightX: number,
    leftX: number,
    startY: number,
    fontSize: number,
    lineHeight: number,
    color: [number, number, number],
  ): number {
    const maxWidth = rightX - leftX;
    const words = text.split(/\s+/).filter(Boolean);
    let current = '';
    let y = startY;
    const flush = () => {
      if (!current) return;
      this.textRight(current, rightX, y, fontSize, color);
      y -= lineHeight;
      current = '';
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (textWidth(candidate, fontSize) > maxWidth && current) {
        flush();
        current = word;
      } else {
        current = candidate;
      }
    }
    flush();
    return y;
  }

  build(): Buffer {
    const PAGE_W = 595;
    const PAGE_H = 842;

    let content = '';
    for (const r of this.rects) {
      content += `${r.color[0]} ${r.color[1]} ${r.color[2]} rg\n${r.x} ${r.y} ${r.w} ${r.h} re f\n`;
    }
    for (const line of this.lines) {
      let hex = '';
      for (const g of line.glyphs) {
        const [gid] = glyphOf(g.cp);
        this.usedGlyphs.set(gid, g.logical);
        hex += gid.toString(16).padStart(4, '0');
      }
      content +=
        `BT /F1 ${line.fontSize} Tf ${line.color[0]} ${line.color[1]} ${line.color[2]} rg ` +
        `1 0 0 1 ${line.x.toFixed(2)} ${line.y.toFixed(2)} Tm <${hex}> Tj ET\n`;
    }

    // ToUnicode CMap.
    const bfEntries: string[] = [];
    for (const [gid, logical] of this.usedGlyphs) {
      const utf16 = Buffer.from(logical, 'utf16le');
      let hexVal = '';
      for (let i = 0; i + 1 < utf16.length; i += 2) {
        hexVal += ((utf16[i + 1] as number) << 8 | (utf16[i] as number)).toString(16).padStart(4, '0');
      }
      bfEntries.push(`<${gid.toString(16).padStart(4, '0')}> <${hexVal}>`);
    }
    const cmapChunks: string[] = [];
    for (let i = 0; i < bfEntries.length; i += 100) {
      const chunk = bfEntries.slice(i, i + 100);
      cmapChunks.push(`${chunk.length} beginbfchar\n${chunk.join('\n')}\nendbfchar`);
    }
    const cmap =
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      `${cmapChunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;

    const objects: Buffer[] = [];
    const addObj = (body: string | Buffer): number => {
      objects.push(Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'));
      return objects.length;
    };

    const fontStreamObj = addObj(
      Buffer.concat([
        Buffer.from(
          `<< /Length ${arabicFontBuffer.length} /Length1 ${arabicFontBuffer.length} >>\nstream\n`,
          'latin1',
        ),
        arabicFontBuffer,
        Buffer.from('\nendstream', 'latin1'),
      ]),
    );
    const fontDescriptorObj = addObj(
      `<< /Type /FontDescriptor /FontName /QMSArabic /Flags 4 /FontBBox [-100 -350 1100 1000] ` +
        `/Ascent 900 /Descent -300 /CapHeight 700 /StemV 80 /FontFile2 ${fontStreamObj} 0 R >>`,
    );
    // Explicit per-glyph widths: without a /W array some renderers fall back
    // to /DW for every glyph and the text overflows the page.
    const gidToAdvance = new Map<number, number>();
    for (const line of this.lines) {
      for (const g of line.glyphs) {
        const [gid, adv] = glyphOf(g.cp);
        gidToAdvance.set(gid, adv);
      }
    }
    const wArray = [...gidToAdvance.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([gid, adv]) => `${gid} [${adv}]`)
      .join(' ');
    const cidFontObj = addObj(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /QMSArabic ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${fontDescriptorObj} 0 R /CIDToGIDMap /Identity /DW 500 /W [${wArray}] >>`,
    );
    const toUnicodeObj = addObj(
      `<< /Length ${Buffer.byteLength(cmap, 'latin1')} >>\nstream\n${cmap}\nendstream`,
    );
    const type0Obj = addObj(
      `<< /Type /Font /Subtype /Type0 /BaseFont /QMSArabic /Encoding /Identity-H ` +
        `/DescendantFonts [${cidFontObj} 0 R] /ToUnicode ${toUnicodeObj} 0 R >>`,
    );
    const contentObj = addObj(
      `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}endstream`,
    );
    const pageObj = addObj(
      `<< /Type /Page /Parent 0 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /Font << /F1 ${type0Obj} 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    // Patch parent reference (pages object is next).
    const pagesObjNum = objects.length + 1;
    objects[pageObj - 1] = Buffer.from(
      objects[pageObj - 1].toString('latin1').replace('/Parent 0 0 R', `/Parent ${pagesObjNum} 0 R`),
      'latin1',
    );
    const pagesObj = addObj(`<< /Type /Pages /Kids [${pageObj} 0 R] /Count 1 >>`);
    const catalogObj = addObj(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);

    // Assemble with buffers to keep the binary font stream intact.
    const parts: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
    const byteOffsets: number[] = [0];
    let length = parts[0].length;
    objects.forEach((obj, idx) => {
      byteOffsets.push(length);
      const header = Buffer.from(`${idx + 1} 0 obj\n`, 'latin1');
      const footer = Buffer.from('\nendobj\n', 'latin1');
      parts.push(header, obj, footer);
      length += header.length + obj.length + footer.length;
    });
    const xrefPos = length;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i += 1) {
      xref += `${String(byteOffsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogObj} 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
    parts.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(parts);
  }
}

const NAVY: [number, number, number] = [0.071, 0.184, 0.29];
const GOLD: [number, number, number] = [0.788, 0.635, 0.153];
const WHITE: [number, number, number] = [1, 1, 1];
const INK: [number, number, number] = [0.13, 0.15, 0.18];
const MUTED: [number, number, number] = [0.38, 0.42, 0.47];

interface DocumentContent {
  titleAr: string;
  unitNameAr: string;
  categoryAr: string;
  versionNumber: number;
  dateAr: string;
  paragraphs: string[];
}

function buildPdfDocument(doc: DocumentContent): Buffer {
  const pdf = new PdfBuilder();
  const PAGE_W = 595;
  // Header band.
  pdf.rect(0, 752, PAGE_W, 90, NAVY);
  pdf.rect(0, 746, PAGE_W, 6, GOLD);
  pdf.textCenter('جامعة المنصورة الأهلية', PAGE_W, 812, 20, WHITE);
  pdf.textCenter('مركز ضمان الجودة والاعتماد الأكاديمي', PAGE_W, 782, 13, [0.85, 0.88, 0.92]);

  // Title block.
  let y = 706;
  y = pdf.paragraph(doc.titleAr, 545, 50, y, 19, 30, NAVY);
  y -= 6;
  pdf.textRight(`الجهة: ${doc.unitNameAr}`, 545, y, 12.5, MUTED);
  y -= 22;
  pdf.textRight(`تصنيف المستند: ${doc.categoryAr}`, 545, y, 12.5, MUTED);
  y -= 22;
  pdf.textRight(`تاريخ الإصدار: ${doc.dateAr} — الإصدار رقم ${doc.versionNumber}`, 545, y, 12.5, MUTED);
  y -= 16;
  pdf.rect(50, y, 495, 1.4, GOLD);
  y -= 34;

  for (const p of doc.paragraphs) {
    y = pdf.paragraph(p, 545, 50, y, 12.5, 23, INK);
    y -= 12;
    if (y < 120) break;
  }

  pdf.rect(50, 64, 495, 1, [0.8, 0.82, 0.85]);
  pdf.textCenter(
    'منصة إدارة التواصل والجودة والاعتماد الأكاديمي — مستند رسمي صادر عن وحدة ضمان الجودة',
    PAGE_W, 44, 9.5, MUTED,
  );
  return pdf.build();
}

/* ------------------------------------------------------------------ */
/* Minimal ZIP (STORE) writer + DOCX generator                         */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(files: { name: string; data: Buffer }[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const crc = crc32(file.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(0, 10); // time
    local.writeUInt16LE(0x21, 12); // date (1980-01-01 + fixed)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(file.data.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, file.data);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(file.data.length, 20);
    cen.writeUInt32LE(file.data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + file.data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildDocxDocument(doc: DocumentContent): Buffer {
  const para = (text: string, opts: { bold?: boolean; size?: number; align?: string } = {}): string => {
    const size = opts.size ?? 24;
    const align = opts.align ?? 'both';
    return (
      `<w:p><w:pPr><w:bidi/><w:jc w:val="${align}"/><w:spacing w:after="140" w:line="360" w:lineRule="auto"/></w:pPr>` +
      `<w:r><w:rPr><w:rtl/><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Cairo"/>` +
      `${opts.bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` +
      `<w:lang w:bidi="ar-EG"/></w:rPr><w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`
    );
  };

  const body = [
    para('جامعة المنصورة الأهلية — مركز ضمان الجودة والاعتماد الأكاديمي', { bold: true, size: 26, align: 'center' }),
    para(doc.titleAr, { bold: true, size: 32, align: 'center' }),
    para(`الجهة: ${doc.unitNameAr}`, { size: 22 }),
    para(`تصنيف المستند: ${doc.categoryAr} — تاريخ الإصدار: ${doc.dateAr} — الإصدار رقم ${doc.versionNumber}`, { size: 22 }),
    ...doc.paragraphs.map((p) => para(p)),
  ].join('');

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${body}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>` +
    `</w:body></w:document>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Cairo"/>` +
    `<w:lang w:val="ar-EG" w:bidi="ar-EG"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:bidi/></w:pPr></w:style>` +
    `</w:styles>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `</Types>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `</Relationships>`;

  const docRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const coreProps =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    `<dc:title>${xmlEscape(doc.titleAr)}</dc:title>` +
    `<dc:creator>وحدة ضمان الجودة — ${xmlEscape(doc.unitNameAr)}</dc:creator>` +
    `<cp:lastModifiedBy>منصة الجودة والاعتماد</cp:lastModifiedBy></cp:coreProperties>`;

  return zipStore([
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(documentXml, 'utf8') },
    { name: 'word/styles.xml', data: Buffer.from(stylesXml, 'utf8') },
    { name: 'word/_rels/document.xml.rels', data: Buffer.from(docRels, 'utf8') },
    { name: 'docProps/core.xml', data: Buffer.from(coreProps, 'utf8') },
  ]);
}

/* ------------------------------------------------------------------ */
/* XLSX generator (ExcelJS)                                            */
/* ------------------------------------------------------------------ */

interface SheetData {
  title: string;
  headers: string[];
  rows: (string | number)[][];
}

async function buildXlsxDocument(doc: DocumentContent, sheet: SheetData): Promise<Buffer> {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'وحدة ضمان الجودة';
  const ws = workbook.addWorksheet(sheet.title.slice(0, 31), {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 3 }],
  });
  ws.mergeCells(1, 1, 1, sheet.headers.length);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${doc.titleAr} — ${doc.unitNameAr}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF122F4A' } };
  titleCell.alignment = { horizontal: 'right', vertical: 'middle' };
  ws.getRow(1).height = 26;
  ws.mergeCells(2, 1, 2, sheet.headers.length);
  const metaCell = ws.getCell(2, 1);
  metaCell.value = `تاريخ الإصدار: ${doc.dateAr} — الإصدار رقم ${doc.versionNumber}`;
  metaCell.font = { name: 'Calibri', size: 11, color: { argb: 'FF5B6672' } };
  metaCell.alignment = { horizontal: 'right' };

  const headerRow = ws.getRow(3);
  sheet.headers.forEach((h, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF122F4A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  headerRow.height = 22;

  sheet.rows.forEach((row, r) => {
    const excelRow = ws.getRow(4 + r);
    row.forEach((value, c) => {
      const cell = excelRow.getCell(c + 1);
      cell.value = value;
      cell.font = { name: 'Calibri', size: 11 };
      cell.alignment = { horizontal: c === 0 ? 'right' : 'center', wrapText: true };
    });
  });
  sheet.headers.forEach((_, i) => {
    ws.getColumn(i + 1).width = i === 0 ? 42 : 18;
  });
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

/* ------------------------------------------------------------------ */
/* Arabic content pools                                                */
/* ------------------------------------------------------------------ */

const UPLOAD_NOTES: readonly string[] = [
  'مرفق الملف بعد اعتماده من مجلس الكلية ومراجعته داخلياً بوحدة الجودة.',
  'تم رفع المستند بصيغته النهائية بعد استيفاء ملاحظات اللجنة الداخلية.',
  'مرفق الإصدار المعتمد من عميد الكلية والممهور بخاتم الكلية.',
  'تم تحديث البيانات حتى نهاية الفصل الدراسي الحالي قبل الرفع.',
  'مرفق الملف شاملاً جميع الملاحق والجداول المطلوبة.',
  'تمت مراجعة المستند من منسق البرنامج قبل الرفع للتأكد من اكتماله.',
  'مرفق المستند بعد توقيع أعضاء لجنة الجودة بالكلية.',
  'تم رفع النسخة بعد دمج ملاحظات المراجعة الداخلية للكلية.',
];

const REVIEW_APPROVED_COMMENTS: readonly string[] = [
  'تمت مراجعة المستند ومطابقته لمتطلبات الاعتماد، والمحتوى مستوفٍ للشروط مع ملاحظات شكلية بسيطة لا تؤثر على سلامة الملف.',
  'الملف مكتمل العناصر ومتسق مع أدلة الجودة المعتمدة، وأوصي بالاعتماد النهائي.',
  'اطلعت على المستند وملاحقه، والبيانات موثقة ومحدثة حتى تاريخ الرفع. الملف جاهز للاعتماد.',
  'المستند يستوفي معايير الجودة المطلوبة من حيث الشكل والمضمون والأدلة الداعمة.',
  'بعد الفحص والتدقيق: لا توجد ملاحظات جوهرية، والمستند متوافق مع خطة المركز للاعتماد.',
  'تم التحقق من سلامة البيانات واتساقها مع التقارير السابقة، وأوصي بإغلاق هذا المطلب بالاعتماد.',
  'المحتوى منظم وموثق بالأدلة، ويعكس ممارسات فعلية داخل الكلية. جاهز للاعتماد النهائي.',
  'راجعت المستند بنداً بنداً مقابل قائمة التحقق، وجميع البنود مستوفاة.',
];

const NEEDS_MOD_COMMENTS: readonly string[] = [
  'يرجى استكمال توقيعات أعضاء لجنة الجودة على الصفحة الأخيرة وإعادة الرفع.',
  'جدول المؤشرات في الصفحة الثالثة لا يتضمن بيانات العام الجامعي الحالي، يرجى التحديث.',
  'بعض الملاحق المشار إليها في متن المستند غير مرفقة فعلياً، يرجى إضافتها.',
  'يرجى توحيد صيغة التواريخ في الجداول واعتماد التقويم الجامعي الرسمي.',
  'قسم خطط التحسين يحتاج إلى ربط كل إجراء بمسؤول ومدة زمنية محددة.',
  'يرجى إضافة محضر اجتماع اللجنة الذي اعتمد هذا المستند ضمن الملاحق.',
  'النسب المذكورة في ملخص المؤشرات غير متسقة مع الجداول التفصيلية، يرجى المراجعة والتصحيح.',
  'يرجى استبدال النسخة الحالية بنسخة موقعة ومختومة من إدارة الكلية.',
  'بند الموارد البشرية يحتاج إلى تحديث أعداد أعضاء هيئة التدريس وفق آخر إحصاء رسمي.',
  'يرجى توضيح آلية متابعة تنفيذ التوصيات الواردة في التقرير السابق.',
];

const REJECT_COMMENTS: readonly string[] = [
  'المستند المرفوع يخص العام الجامعي السابق ولا يتضمن بيانات العام الحالي المطلوبة، يرجى إعادة الرفع بالمستند الصحيح.',
  'تم رفع ملف مختلف تماماً عن المستند المطلوب في هذا الحدث، يرجى مراجعة وصف الطلب وإعادة الرفع.',
  'الملف تالف ولا يمكن فتحه أو قراءة محتواه، يرجى إعادة الرفع بصيغة سليمة.',
];

const CANCEL_REASONS: readonly string[] = [
  'تم إلغاء هذا المطلب بعد دمج الكلية بياناتها ضمن تقرير موحد على مستوى الجامعة.',
  'ألغي المطلب بقرار من إدارة المركز بعد تأجيل زيارة الاعتماد للفصل الدراسي القادم.',
  'تم الإلغاء لازدواج الطلب مع حدث آخر جارٍ لنفس المستند.',
];

const CONVERSATION_PAIRS: readonly [string, string][] = [
  [
    'هل يمكن مد مهلة الرفع أسبوعاً إضافياً لاستكمال توقيعات اللجنة؟',
    'تمت الموافقة على المد حتى نهاية الأسبوع القادم، على أن يتم الرفع قبل موعد المراجعة المقرر.',
  ],
  [
    'هل يقبل المركز رفع الجداول بصيغة إكسل بدلاً من تضمينها داخل الملف؟',
    'نعم، تقبل الجداول بصيغة إكسل كملحق مستقل مع الإشارة إليها في متن المستند.',
  ],
  [
    'هل يشمل الطلب برامج الدراسات العليا أم يقتصر على مرحلة البكالوريوس؟',
    'يقتصر الطلب في هذه المرحلة على برامج البكالوريوس فقط.',
  ],
  [
    'نرجو توضيح المقصود ببند الأدلة الداعمة في وصف الطلب.',
    'يقصد به المحاضر والتقارير والصور الموثقة التي تثبت تنفيذ ما ورد بالمستند.',
  ],
];

const BODY_TEMPLATES: readonly string[] = [
  'أعدت وحدة ضمان الجودة بـ{unit} هذا المستند ضمن منظومة متابعة متطلبات الاعتماد الأكاديمي التي يشرف عليها مركز ضمان الجودة والاعتماد بالجامعة، وذلك في إطار الاستعدادات الجارية لاستيفاء معايير الهيئة القومية لضمان جودة التعليم والاعتماد للعام الجامعي 2025 / 2026.',
  'يتضمن المستند عرضاً تفصيلياً للوضع الراهن والإجراءات المنفذة خلال الفترة الماضية، مدعوماً بالأدلة والمؤشرات الكمية المستخرجة من سجلات الكلية الرسمية، وبما يعكس الممارسات الفعلية داخل الوحدات والأقسام المعنية دون تجميل أو اختصار مخل.',
  'روعي عند إعداد هذا الإصدار مراجعة ملاحظات المراجعة الداخلية وملاحظات مركز الجودة على الإصدارات السابقة، وتم تضمين خطة تحسين واضحة تتضمن الإجراءات التصحيحية والمسؤولين عن التنفيذ والمدد الزمنية المستهدفة ومؤشرات قياس الإنجاز.',
  'تؤكد إدارة الكلية التزامها الكامل بسياسة الجودة المعتمدة بالجامعة وبآليات التحسين المستمر، وتتعهد بتحديث البيانات الواردة بهذا المستند دورياً وإخطار المركز بأي مستجدات جوهرية فور حدوثها.',
  'تم اعتماد هذا المستند من مجلس الكلية ولجنة الجودة بها بعد مناقشة مستفيضة لبنوده، وهو متاح لأعضاء هيئة التدريس والجهات المعنية داخل الكلية للاطلاع والمتابعة عبر وحدة ضمان الجودة.',
];

function bodyParagraphs(unitNameAr: string): string[] {
  const shuffled = [...BODY_TEMPLATES];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j] as string, shuffled[i] as string];
  }
  return shuffled.slice(0, randInt(3, 4)).map((p) => p.replaceAll('{unit}', unitNameAr));
}

/** Category-flavoured spreadsheet content for XLSX versions. */
function sheetForCategory(categoryAr: string, unitNameAr: string): SheetData {
  if (categoryAr.includes('مقررات')) {
    return {
      title: 'توصيف المقررات',
      headers: ['المقرر', 'عدد الساعات المعتمدة', 'حالة التوصيف', 'نسبة التغطية'],
      rows: [
        ['مقدمة في الحوسبة', 3, 'معتمد', '100%'],
        ['هياكل البيانات', 3, 'معتمد', '100%'],
        ['قواعد البيانات', 4, 'قيد المراجعة', '85%'],
        ['هندسة البرمجيات', 3, 'معتمد', '100%'],
        ['شبكات الحاسب', 3, 'قيد المراجعة', '90%'],
        ['الذكاء الاصطناعي', 4, 'معتمد', '100%'],
      ],
    };
  }
  if (categoryAr.includes('سلامة')) {
    return {
      title: 'كشف السلامة',
      headers: ['المختبر / المعمل', 'طفايات الحريق', 'مخارج الطوارئ', 'تاريخ آخر فحص', 'الحالة'],
      rows: [
        ['مختبر الكيمياء العضوية', 'متوفرة', 'سليمة', '2026-10-12', 'مطابق'],
        ['مختبر الأحياء الدقيقة', 'متوفرة', 'سليمة', '2026-10-15', 'مطابق'],
        ['معمل التشريح', 'متوفرة', 'يحتاج صيانة', '2026-09-28', 'قيد المعالجة'],
        ['مختبر الفيزياء', 'متوفرة', 'سليمة', '2026-10-20', 'مطابق'],
        ['معمل الحاسب الآلي', 'متوفرة', 'سليمة', '2026-11-02', 'مطابق'],
      ],
    };
  }
  return {
    title: 'بيان المؤشرات',
    headers: ['المؤشر', 'القيمة الحالية', 'المستهدف', 'نسبة الإنجاز'],
    rows: [
      [`نسبة استيفاء ملفات ${unitNameAr}`, '86%', '95%', '90%'],
      ['نسبة رضا الطلاب عن الخدمات', '82%', '85%', '96%'],
      ['نسبة رضا أعضاء هيئة التدريس', '79%', '85%', '93%'],
      ['عدد ورش تدريب الجودة المنفذة', 6, 8, '75%'],
      ['نسبة إغلاق ملاحظات المراجعة الداخلية', '88%', '100%', '88%'],
      ['عدد الاجتماعات الموثقة للجان الجودة', 9, 10, '90%'],
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Dataset definitions                                                 */
/* ------------------------------------------------------------------ */

interface RefUser {
  _id: Types.ObjectId;
  fullNameAr: string;
  email: string;
  role: string;
  jobTitleAr: string;
}

interface RefUnit {
  _id: Types.ObjectId;
  nameAr: string;
}

const EXTRA_FACULTIES = [
  { code: 'DENT', nameAr: 'كلية طب وجراحة الفم والأسنان', descriptionAr: 'تضم برنامج طب وجراحة الفم والأسنان ووحدة ضمان الجودة بالكلية.' },
  { code: 'PHARM', nameAr: 'كلية الصيدلة', descriptionAr: 'تضم برامج الصيدلة والصيدلة الإكلينيكية ووحدة ضمان الجودة بالكلية.' },
  { code: 'NURS', nameAr: 'كلية التمريض', descriptionAr: 'تضم برنامج علوم التمريض ووحدة ضمان الجودة بالكلية.' },
  { code: 'AHST', nameAr: 'كلية تكنولوجيا العلوم الصحية التطبيقية', descriptionAr: 'تضم برامج المختبرات الطبية وتكنولوجيا الأشعة ووحدة ضمان الجودة بالكلية.' },
  { code: 'ECON', nameAr: 'كلية الاقتصاد والعلوم الإدارية', descriptionAr: 'تضم برامج التسويق الرقمي وريادة الأعمال والمحاسبة القانونية وإدارة الأعمال الهندسية ووحدة ضمان الجودة بالكلية.' },
] as const;

const EXTRA_PROGRAMS = [
  { facultyCode: 'ENG', code: 'ENG-CIVIL', nameAr: 'برنامج الهندسة المدنية' },
  { facultyCode: 'ENG', code: 'ENG-ELEC', nameAr: 'برنامج الهندسة الكهربائية' },
  { facultyCode: 'ENG', code: 'ENG-MECH', nameAr: 'برنامج الهندسة الميكانيكية' },
  { facultyCode: 'ARTS', code: 'ARTS-HIST', nameAr: 'برنامج التاريخ والحضارة' },
  { facultyCode: 'DENT', code: 'DENT-BDS', nameAr: 'برنامج طب وجراحة الفم والأسنان' },
  { facultyCode: 'PHARM', code: 'PHARM-PHARMD', nameAr: 'برنامج الصيدلة الإكلينيكية' },
  { facultyCode: 'PHARM', code: 'PHARM-BPHARM', nameAr: 'برنامج الصيدلة' },
  { facultyCode: 'NURS', code: 'NURS-BSN', nameAr: 'برنامج علوم التمريض' },
  { facultyCode: 'AHST', code: 'AHST-MLT', nameAr: 'برنامج تكنولوجيا المختبرات الطبية' },
  { facultyCode: 'AHST', code: 'AHST-RAD', nameAr: 'برنامج تكنولوجيا الأشعة والتصوير الطبي' },
  { facultyCode: 'ECON', code: 'ECON-DM', nameAr: 'برنامج التسويق الرقمي والعمليات الإلكترونية' },
  { facultyCode: 'ECON', code: 'ECON-ENT', nameAr: 'برنامج ريادة الأعمال الإلكترونية' },
  { facultyCode: 'ECON', code: 'ECON-LACC', nameAr: 'برنامج المحاسبة القانونية' },
  { facultyCode: 'ECON', code: 'ECON-EBA', nameAr: 'برنامج إدارة الأعمال الهندسية' },
] as const;

const EXTRA_USERS = [
  { email: 'arts.quality@mnu.edu.eg', fullNameAr: 'د. سامح عبد العزيز النجار', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'ARTS' },
  { email: 'dent.quality@mnu.edu.eg', fullNameAr: 'د. رنا محمد الشاذلي', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'DENT' },
  { email: 'pharm.quality@mnu.edu.eg', fullNameAr: 'د. عمرو حسن البسيوني', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'PHARM' },
  { email: 'nurs.quality@mnu.edu.eg', fullNameAr: 'د. فاطمة الزهراء علي حسن', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'NURS' },
  { email: 'ahst.quality@mnu.edu.eg', fullNameAr: 'د. ياسمين خالد مراد', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'AHST' },
  { email: 'econ.quality@mnu.edu.eg', fullNameAr: 'د. شريف أحمد الغمري', role: USER_ROLES.FACULTY_UNIT_DIRECTOR, jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR, facultyCode: 'ECON' },
  { email: 'reviewer3@mnu.edu.eg', fullNameAr: 'أ.د. محمود عبد الحميد رضوان', role: USER_ROLES.REVIEWER, jobTitleAr: USER_JOB_TITLES_AR.REVIEWER, facultyCode: undefined },
  { email: 'reviewer4@mnu.edu.eg', fullNameAr: 'د. نورهان السيد عوض', role: USER_ROLES.REVIEWER, jobTitleAr: USER_JOB_TITLES_AR.REVIEWER, facultyCode: undefined },
  { email: 'reviewer5@mnu.edu.eg', fullNameAr: 'د. هاني فاروق عبد الله', role: USER_ROLES.REVIEWER, jobTitleAr: USER_JOB_TITLES_AR.REVIEWER, facultyCode: undefined },
] as const;

type PathKind =
  | 'APPROVED_FAST'
  | 'APPROVED_SLOW'
  | 'UNDER_REVIEW'
  | 'UNDER_REVIEW_FLAGGED'
  | 'READY'
  | 'REVIEWED'
  | 'NEEDS_MOD'
  | 'NEEDS_MOD_AGAIN'
  | 'LOOP_UNDER'
  | 'REJECTED'
  | 'REQUIRED'
  | 'CANCELLED_EARLY'
  | 'CANCELLED_AFTER_UPLOAD'
  | 'RESTORED_UNDER_REVIEW'
  | 'DRAFT';

interface SlotDef {
  targetCode: string;
  path: PathKind;
}

interface EventDef {
  key: string;
  titleAr: string;
  documentCategoryAr: string;
  descriptionAr: string;
  createdDaysAgo: number;
  publishDelayHours: number | null; // null = stays a hidden draft
  dueOffsetDays: number; // from today; negative = overdue
  priority: EventPriority;
  scope: EventScope;
  targetFacultyCode?: string;
  targetProgramCode?: string;
  allowedFormats?: AllowedFileFormat[];
  createdByDeputy?: boolean;
  closedDaysAgo?: number;
  slots: SlotDef[];
}

const ALL_FACULTY_CODES = ['ENG', 'MED', 'ARTS', 'DENT', 'PHARM', 'NURS', 'AHST', 'ECON'];
const ALL_PROGRAM_CODES = [
  'ENG-SE', 'ENG-ARCH', 'ENG-CIVIL', 'ENG-ELEC', 'ENG-MECH',
  'MED-MBBS', 'ARTS-AR', 'ARTS-EN', 'ARTS-HIST', 'DENT-BDS',
  'PHARM-PHARMD', 'PHARM-BPHARM', 'NURS-BSN', 'AHST-MLT', 'AHST-RAD',
  'ECON-DM', 'ECON-ENT', 'ECON-LACC', 'ECON-EBA',
];

function facultySlots(map: Partial<Record<string, PathKind>>, fallback: PathKind): SlotDef[] {
  return ALL_FACULTY_CODES.map((code) => ({ targetCode: code, path: map[code] ?? fallback }));
}
function programSlots(map: Partial<Record<string, PathKind>>, fallback: PathKind): SlotDef[] {
  return ALL_PROGRAM_CODES.map((code) => ({ targetCode: code, path: map[code] ?? fallback }));
}

const EVENT_DEFS: EventDef[] = [
  {
    key: 'E1',
    titleAr: 'الدراسة الذاتية للجامعة للعام الجامعي 2025 / 2026',
    documentCategoryAr: 'الدراسة الذاتية',
    descriptionAr: 'مطلوب من كل كلية رفع الدراسة الذاتية الخاصة بها وفق النموذج الموحد المعتمد من المركز، متضمنة تحليل الوضع الراهن ونقاط القوة وفرص التحسين.',
    createdDaysAgo: 88, publishDelayHours: 6, dueOffsetDays: -60,
    priority: EVENT_PRIORITIES.IMPORTANT, scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
    closedDaysAgo: 55,
    slots: facultySlots({ ENG: 'APPROVED_SLOW', DENT: 'APPROVED_SLOW', AHST: 'APPROVED_SLOW' }, 'APPROVED_FAST'),
  },
  {
    key: 'E2',
    titleAr: 'توصيف البرامج الأكاديمية المعتمد',
    documentCategoryAr: 'توصيف البرامج',
    descriptionAr: 'رفع وثيقة توصيف كل برنامج أكاديمي متضمنة أهداف البرنامج ومخرجات التعلم المستهدفة ومصفوفة اتساق المقررات مع مخرجات البرنامج.',
    createdDaysAgo: 80, publishDelayHours: 10, dueOffsetDays: -45,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.ALL_PROGRAMS,
    closedDaysAgo: 40,
    slots: programSlots({ 'ARTS-EN': 'APPROVED_SLOW', 'AHST-RAD': 'CANCELLED_EARLY' }, 'APPROVED_FAST'),
  },
  {
    key: 'E3',
    titleAr: 'تقارير المراجعة الداخلية السنوية للكليات',
    documentCategoryAr: 'تقارير الجودة',
    descriptionAr: 'رفع تقرير المراجعة الداخلية السنوي لكل كلية متضمناً نتائج التدقيق على الوحدات والأقسام وخطة معالجة عدم المطابقات.',
    createdDaysAgo: 70, publishDelayHours: 8, dueOffsetDays: -20,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
    slots: facultySlots(
      { ENG: 'APPROVED_FAST', MED: 'NEEDS_MOD', ARTS: 'UNDER_REVIEW', DENT: 'APPROVED_SLOW', PHARM: 'REQUIRED', NURS: 'REQUIRED', AHST: 'RESTORED_UNDER_REVIEW', ECON: 'NEEDS_MOD' },
      'REQUIRED',
    ),
  },
  {
    key: 'E4',
    titleAr: 'ملفات توصيف المقررات الدراسية',
    documentCategoryAr: 'توصيف المقررات',
    descriptionAr: 'رفع ملف توصيف مقررات كل برنامج للفصل الدراسي الحالي وفق نموذج الهيئة القومية، شاملاً توصيفات جميع المقررات الإجبارية والاختيارية.',
    createdDaysAgo: 55, publishDelayHours: 12, dueOffsetDays: -10,
    priority: EVENT_PRIORITIES.IMPORTANT, scope: EVENT_SCOPES.ALL_PROGRAMS,
    slots: programSlots(
      {
        'ENG-SE': 'APPROVED_FAST', 'ENG-ARCH': 'UNDER_REVIEW', 'ENG-CIVIL': 'NEEDS_MOD',
        'ENG-ELEC': 'APPROVED_SLOW', 'ENG-MECH': 'REQUIRED', 'MED-MBBS': 'UNDER_REVIEW',
        'ARTS-AR': 'APPROVED_FAST', 'ARTS-EN': 'REVIEWED', 'ARTS-HIST': 'READY',
        'DENT-BDS': 'APPROVED_FAST', 'PHARM-PHARMD': 'NEEDS_MOD_AGAIN', 'PHARM-BPHARM': 'UNDER_REVIEW',
        'NURS-BSN': 'REQUIRED', 'AHST-MLT': 'APPROVED_FAST', 'AHST-RAD': 'READY',
        'ECON-DM': 'UNDER_REVIEW', 'ECON-ENT': 'READY', 'ECON-LACC': 'APPROVED_FAST', 'ECON-EBA': 'NEEDS_MOD',
      },
      'REQUIRED',
    ),
  },
  {
    key: 'E5',
    titleAr: 'خطة التحسين المستمر لكلية الهندسة',
    documentCategoryAr: 'خطط التحسين',
    descriptionAr: 'رفع خطة التحسين المستمر للكلية بناءً على نتائج المراجعة الداخلية ومؤشرات الأداء، مع تحديد المسؤوليات والمدد الزمنية.',
    createdDaysAgo: 40, publishDelayHours: 5, dueOffsetDays: 5,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.SINGLE_FACULTY,
    targetFacultyCode: 'ENG',
    slots: [{ targetCode: 'ENG', path: 'UNDER_REVIEW' }],
  },
  {
    key: 'E6',
    titleAr: 'ملف التقدم للاعتماد البرامجي — الطب والجراحة',
    documentCategoryAr: 'ملفات الاعتماد',
    descriptionAr: 'رفع ملف التقدم للاعتماد البرامجي لبرنامج الطب والجراحة شاملاً الدراسة الذاتية للبرنامج وجميع الأدلة الداعمة وفق معايير الاعتماد البرامجي.',
    createdDaysAgo: 38, publishDelayHours: 4, dueOffsetDays: 2,
    priority: EVENT_PRIORITIES.URGENT, scope: EVENT_SCOPES.SINGLE_PROGRAM,
    targetProgramCode: 'MED-MBBS',
    slots: [{ targetCode: 'MED-MBBS', path: 'LOOP_UNDER' }],
  },
  {
    key: 'E7',
    titleAr: 'تقارير رضا أصحاب المصلحة للعام الحالي',
    documentCategoryAr: 'تقارير المتابعة',
    descriptionAr: 'رفع تقرير نتائج استبيانات رضا الطلاب وأعضاء هيئة التدريس وأرباب العمل عن خدمات الكلية وبرامجها، مع تحليل النتائج وخطة الاستجابة.',
    createdDaysAgo: 30, publishDelayHours: 9, dueOffsetDays: 3,
    priority: EVENT_PRIORITIES.URGENT, scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
    slots: facultySlots(
      { ENG: 'APPROVED_FAST', MED: 'UNDER_REVIEW', ARTS: 'REVIEWED', DENT: 'READY', PHARM: 'UNDER_REVIEW', NURS: 'APPROVED_SLOW', AHST: 'REQUIRED', ECON: 'UNDER_REVIEW' },
      'REQUIRED',
    ),
  },
  {
    key: 'E8',
    titleAr: 'ملف ضمان الجودة والاعتماد لكلية الآداب والعلوم الإنسانية',
    documentCategoryAr: 'ملفات الجودة',
    descriptionAr: 'رفع الملف الشامل لضمان الجودة بالكلية متضمناً الهيكل التنظيمي لوحدة الجودة وأدلة الإجراءات وخطط الأنشطة السنوية.',
    createdDaysAgo: 25, publishDelayHours: 7, dueOffsetDays: 6,
    priority: EVENT_PRIORITIES.IMPORTANT, scope: EVENT_SCOPES.SINGLE_FACULTY,
    targetFacultyCode: 'ARTS',
    slots: [{ targetCode: 'ARTS', path: 'REVIEWED' }],
  },
  {
    key: 'E9',
    titleAr: 'وثائق السلامة والصحة المهنية بالمختبرات والمعامل',
    documentCategoryAr: 'وثائق السلامة',
    descriptionAr: 'رفع كشوف فحص السلامة والصحة المهنية لمختبرات ومعامل كل برنامج، متضمنة حالة طفايات الحريق ومخارج الطوارئ وخطط الإخلاء.',
    createdDaysAgo: 18, publishDelayHours: 6, dueOffsetDays: 12,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.ALL_PROGRAMS,
    slots: programSlots(
      {
        'ENG-ARCH': 'READY', 'ENG-ELEC': 'UNDER_REVIEW', 'MED-MBBS': 'READY',
        'ARTS-EN': 'NEEDS_MOD', 'DENT-BDS': 'UNDER_REVIEW', 'PHARM-BPHARM': 'READY',
        'AHST-MLT': 'APPROVED_FAST', 'ECON-DM': 'READY',
      },
      'REQUIRED',
    ),
  },
  {
    key: 'E10',
    titleAr: 'ملف زيارة فريق الاعتماد المؤسسي',
    documentCategoryAr: 'ملفات الاعتماد',
    descriptionAr: 'رفع ملف الأدلة الشامل استعداداً لزيارة فريق الاعتماد المؤسسي، متضمناً جميع المستندات الداعمة مرتبة وفق محاور التقييم المؤسسي.',
    createdDaysAgo: 12, publishDelayHours: 5, dueOffsetDays: 1,
    priority: EVENT_PRIORITIES.URGENT, scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
    slots: facultySlots(
      { ENG: 'APPROVED_FAST', MED: 'UNDER_REVIEW_FLAGGED', ARTS: 'NEEDS_MOD', DENT: 'UNDER_REVIEW_FLAGGED', PHARM: 'READY', NURS: 'UNDER_REVIEW', AHST: 'REQUIRED', ECON: 'READY' },
      'REQUIRED',
    ),
  },
  {
    key: 'E11',
    titleAr: 'اللائحة الداخلية لوحدة ضمان الجودة بكلية الصيدلة',
    documentCategoryAr: 'اللوائح والسياسات',
    descriptionAr: 'رفع اللائحة الداخلية المحدثة لوحدة ضمان الجودة بالكلية بعد اعتمادها من مجلس الكلية، متضمنة تشكيل اللجان واختصاصاتها.',
    createdDaysAgo: 6, publishDelayHours: 8, dueOffsetDays: 9,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.SINGLE_FACULTY,
    targetFacultyCode: 'PHARM', createdByDeputy: true,
    allowedFormats: [ALLOWED_FILE_FORMATS.PDF, ALLOWED_FILE_FORMATS.DOCX],
    slots: [{ targetCode: 'PHARM', path: 'READY' }],
  },
  {
    key: 'E12',
    titleAr: 'ملفات التقدم للاعتماد الدولي للبرامج',
    documentCategoryAr: 'ملفات الاعتماد',
    descriptionAr: 'مسودة حدث قيد الإعداد: رفع ملفات التقدم للاعتماد الدولي لكل برنامج وفق متطلبات جهات الاعتماد الدولية المستهدفة.',
    createdDaysAgo: 3, publishDelayHours: null, dueOffsetDays: 30,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.ALL_PROGRAMS,
    slots: programSlots({}, 'DRAFT'),
  },
  {
    key: 'E13',
    titleAr: 'محاضر اجتماعات لجان الجودة بالكليات — الربع الأول',
    documentCategoryAr: 'محاضر الاجتماعات',
    descriptionAr: 'رفع محاضر اجتماعات لجان الجودة بالكليات عن الربع الأول من العام الجامعي، موقعة من أعضاء اللجان ومتضمنة قرارات المتابعة.',
    createdDaysAgo: 20, publishDelayHours: 6, dueOffsetDays: -12,
    priority: EVENT_PRIORITIES.NORMAL, scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
    closedDaysAgo: 8,
    slots: facultySlots(
      { ENG: 'APPROVED_FAST', MED: 'APPROVED_FAST', ARTS: 'REJECTED', DENT: 'APPROVED_SLOW', PHARM: 'APPROVED_FAST', NURS: 'CANCELLED_AFTER_UPLOAD', AHST: 'APPROVED_FAST' },
      'APPROVED_FAST',
    ),
  },
  {
    key: 'E14',
    titleAr: 'تقرير متابعة الخريجين وسوق العمل — برنامج علوم التمريض',
    documentCategoryAr: 'تقارير المتابعة',
    descriptionAr: 'رفع تقرير متابعة خريجي البرنامج ونتائج دراسة احتياجات سوق العمل وفرص التوظيف، مع خطة تطوير البرنامج في ضوء النتائج.',
    createdDaysAgo: 45, publishDelayHours: 6, dueOffsetDays: -5,
    priority: EVENT_PRIORITIES.IMPORTANT, scope: EVENT_SCOPES.SINGLE_PROGRAM,
    targetProgramCode: 'NURS-BSN',
    slots: [{ targetCode: 'NURS-BSN', path: 'REQUIRED' }],
  },
];

/* ------------------------------------------------------------------ */
/* Journey engine                                                      */
/* ------------------------------------------------------------------ */

const MIME_BY_FORMAT: Record<AllowedFileFormat, string> = {
  PDF: 'application/pdf',
  DOCX: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const EXT_BY_FORMAT: Record<AllowedFileFormat, string> = {
  PDF: 'pdf',
  DOCX: 'docx',
  XLSX: 'xlsx',
};

const IP_POOL = ['197.32.14.', '41.46.60.', '196.128.9.', '10.10.4.', '41.234.17.'];
const UA_POOL = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
  'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
];

interface World {
  storage: LocalDiskStorageProvider;
  sysAdmin: RefUser;
  director: RefUser;
  deputy: RefUser;
  unitDirectors: Map<string, RefUser>;
  reviewers: RefUser[];
  inactiveReviewer: RefUser;
  faculties: Map<string, RefUnit>;
  programs: Map<string, RefUnit & { facultyCode: string }>;
  reviewerCursor: number;
  flaggedSubmissionIds: Types.ObjectId[];
}

interface EventCtx {
  eventId: Types.ObjectId;
  titleAr: string;
  categoryAr: string;
  centerActor: RefUser;
  publishedAt: Date | null;
  createdAt: Date;
  closedAt: Date | null;
  allowedFormats: AllowedFileFormat[];
}

function randomIp(): string {
  return `${pick(IP_POOL)}${randInt(2, 250)}`;
}

async function saveAudit(
  actor: RefUser,
  action: string,
  summaryAr: string,
  entityType: string,
  entityId: Types.ObjectId | string,
  facultyId: Types.ObjectId | null,
  at: Date,
  beforeState: Record<string, unknown> | null = null,
  afterState: Record<string, unknown> | null = null,
): Promise<void> {
  await new AuditLogModel({
    actorId: actor._id,
    actorEmail: actor.email,
    actorNameAr: actor.fullNameAr,
    actorRole: actor.role,
    actorJobTitleAr: actor.jobTitleAr,
    action,
    summaryAr,
    entityType,
    entityId: String(entityId),
    facultyId,
    beforeState,
    afterState,
    ipAddress: randomIp(),
    userAgent: pick(UA_POOL),
    createdAt: at,
  }).save({ timestamps: false });
}

async function saveNotification(args: {
  recipient: RefUser;
  type: string;
  titleAr: string;
  bodyAr: string;
  entityType: string;
  entityId: Types.ObjectId;
  eventId: Types.ObjectId | null;
  submissionId: Types.ObjectId | null;
  at: Date;
}): Promise<void> {
  const ageDays = (now.getTime() - args.at.getTime()) / DAY_MS;
  const isRead = rand() < (ageDays > 3 ? 0.85 : 0.35);
  let readAt: Date | null = null;
  if (isRead) {
    readAt = new Date(Math.min(args.at.getTime() + randInt(1, 20) * HOUR_MS, now.getTime()));
  }
  await new NotificationModel({
    recipientUserId: args.recipient._id,
    type: args.type,
    titleAr: args.titleAr,
    bodyAr: args.bodyAr,
    entityType: args.entityType,
    entityId: args.entityId,
    eventId: args.eventId,
    submissionId: args.submissionId,
    actionPath:
      args.entityType === POLYMORPHIC_ENTITY_TYPES.EVENT
        ? `/events/${args.entityId}`
        : `/submissions/${args.entityId}`,
    isRead,
    readAt,
    emailStatus: EMAIL_DELIVERY_STATUSES.SKIPPED,
    emailError: null,
    createdAt: args.at,
    updatedAt: readAt ?? args.at,
  }).save({ timestamps: false });
}

function chooseFormat(ev: EventCtx): AllowedFileFormat {
  const dataish = ev.categoryAr.includes('مقررات') || ev.categoryAr.includes('سلامة');
  const bag: AllowedFileFormat[] = dataish
    ? ['XLSX', 'XLSX', 'PDF', 'DOCX']
    : ['PDF', 'PDF', 'DOCX', 'XLSX'];
  const allowed = bag.filter((f) => ev.allowedFormats.includes(f));
  return allowed.length > 0 ? pick(allowed) : (ev.allowedFormats[0] as AllowedFileFormat);
}

interface SlotTarget {
  targetType: string;
  facultyCode: string;
  faculty: RefUnit;
  program: (RefUnit & { facultyCode: string }) | null;
  unitNameAr: string;
}

async function runJourney(
  world: World,
  ev: EventCtx,
  slot: SlotDef,
  target: SlotTarget,
): Promise<void> {
  const director = world.unitDirectors.get(target.facultyCode) as RefUser;
  const centers = [world.director, world.deputy];
  const submissionId = new Types.ObjectId();
  const slotCreatedAt = ev.publishedAt ?? ev.createdAt;
  const summaryBase = `${ev.titleAr} — ${target.unitNameAr}`.slice(0, 300);

  // Pacing: compress step sizes when the event window is short.
  const windowEnd = ev.closedAt ?? now;
  const windowDays = Math.max(1, (windowEnd.getTime() - slotCreatedAt.getTime()) / DAY_MS);
  const pace = windowDays < 25 ? 0.35 : 1;
  const hardLimit = new Date(windowEnd.getTime() - HOUR_MS);

  let t = new Date(slotCreatedAt);
  const advance = (minH: number, maxH: number): void => {
    t = new Date(t.getTime() + randInt(minH, maxH) * pace * HOUR_MS);
    if (t > hardLimit) t = new Date(hardLimit.getTime() - randInt(1, 5) * HOUR_MS);
    if (t > now) t = new Date(now.getTime() - randInt(20, 90) * 60 * 1000);
  };

  const state = {
    status: SUBMISSION_STATUSES.REQUIRED as SubmissionStatus,
    version: 0,
    currentVersionId: null as Types.ObjectId | null,
    assignedReviewer: null as RefUser | null,
    previousReviewer: null as RefUser | null,
    reviewedVersion: null as number | null,
    reviewedBy: null as RefUser | null,
    reviewedAt: null as Date | null,
    finallyApprovedBy: null as RefUser | null,
    finallyApprovedAt: null as Date | null,
    lastUploadedAt: null as Date | null,
    lastActionAt: new Date(slotCreatedAt),
  };

  const addNote = async (args: {
    author: RefUser;
    noteType: string;
    contentAr: string | null;
    linkedVersionNumber?: number | null;
    fromStatus?: SubmissionStatus | null;
    toStatus?: SubmissionStatus | null;
  }): Promise<void> => {
    await new SubmissionNoteModel({
      submissionId,
      eventId: ev.eventId,
      facultyId: target.faculty._id,
      noteType: args.noteType,
      eventSummaryAr: summaryBase,
      authorId: args.author._id,
      authorRole: args.author.role,
      authorJobTitleAr: args.author.jobTitleAr,
      contentAr: args.contentAr,
      linkedVersionNumber: args.linkedVersionNumber ?? null,
      fromStatus: args.fromStatus ?? null,
      toStatus: args.toStatus ?? null,
      createdAt: t,
    }).save({ timestamps: false });
    state.lastActionAt = new Date(t);
  };

  const notifyStatus = async (toStatus: SubmissionStatus): Promise<void> => {
    await saveNotification({
      recipient: director,
      type: NOTIFICATION_TYPES.STATUS_CHANGED,
      titleAr: 'تغيّرت حالة المستند',
      bodyAr: `أصبحت حالة مستند «${ev.titleAr}» الآن: ${SUBMISSION_STATUS_LABELS_AR[toStatus]}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submissionId,
      eventId: ev.eventId,
      submissionId,
      at: t,
    });
  };

  const doUpload = async (): Promise<void> => {
    state.version += 1;
    const format = chooseFormat(ev);
    const docContent: DocumentContent = {
      titleAr: ev.titleAr,
      unitNameAr: target.unitNameAr,
      categoryAr: ev.categoryAr,
      versionNumber: state.version,
      dateAr: formatDateAr(t),
      paragraphs: bodyParagraphs(target.unitNameAr),
    };
    const buffer =
      format === ALLOWED_FILE_FORMATS.PDF
        ? buildPdfDocument(docContent)
        : format === ALLOWED_FILE_FORMATS.DOCX
          ? buildDocxDocument(docContent)
          : await buildXlsxDocument(docContent, sheetForCategory(ev.categoryAr, target.unitNameAr));
    const storageKey =
      `${t.getFullYear()}/${ev.eventId.toHexString()}/${submissionId.toHexString()}` +
      `/v${state.version}_${randomUUID()}.${EXT_BY_FORMAT[format]}`;
    const put = await world.storage.putBuffer(storageKey, buffer);
    const versionId = new Types.ObjectId();
    const uploadNote = pick(UPLOAD_NOTES);
    await new DocumentVersionModel({
      _id: versionId,
      submissionId,
      eventId: ev.eventId,
      facultyId: target.faculty._id,
      versionNumber: state.version,
      originalFilename: `${ev.categoryAr} - ${target.unitNameAr}.${EXT_BY_FORMAT[format]}`,
      fileFormat: format,
      mimeType: MIME_BY_FORMAT[format],
      byteSize: put.byteSize,
      sha256Checksum: put.sha256Checksum,
      storageProvider: 'LOCAL',
      storageKey,
      uploadNoteAr: uploadNote,
      uploadedById: director._id,
      createdAt: t,
    }).save({ timestamps: false });

    const fromStatus = state.status;
    state.currentVersionId = versionId;
    state.lastUploadedAt = new Date(t);
    state.status = SUBMISSION_STATUSES.UPLOADED_READY;
    state.assignedReviewer = null;
    if (state.reviewedBy) state.previousReviewer = state.reviewedBy;

    await addNote({
      author: director,
      noteType: SUBMISSION_NOTE_TYPES.UPLOAD_NOTE,
      contentAr: uploadNote,
      linkedVersionNumber: state.version,
      fromStatus,
      toStatus: SUBMISSION_STATUSES.UPLOADED_READY,
    });
    for (const center of centers) {
      await saveNotification({
        recipient: center,
        type: NOTIFICATION_TYPES.VERSION_UPLOADED,
        titleAr: 'رفع جديد بانتظار التوجيه',
        bodyAr: `قامت ${target.unitNameAr} برفع الإصدار ${state.version} من مستند «${ev.titleAr}».`,
        entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
        entityId: submissionId,
        eventId: ev.eventId,
        submissionId,
        at: t,
      });
    }
    await saveAudit(
      director, 'SUBMISSION_VERSION_UPLOADED',
      `رفع الإصدار ${state.version} من مستند «${ev.titleAr}» (${target.unitNameAr}).`,
      POLYMORPHIC_ENTITY_TYPES.DOCUMENT_VERSION, versionId, target.faculty._id, t,
      null, { versionNumber: state.version, fileFormat: format },
    );
  };

  const doAssign = async (forcedReviewer?: RefUser): Promise<void> => {
    const reviewer =
      forcedReviewer ?? (world.reviewers[world.reviewerCursor++ % world.reviewers.length] as RefUser);
    const fromStatus = state.status;
    if (state.assignedReviewer && state.assignedReviewer._id !== reviewer._id) {
      state.previousReviewer = state.assignedReviewer;
    }
    state.assignedReviewer = reviewer;
    state.status = SUBMISSION_STATUSES.UNDER_REVIEW;
    await addNote({
      author: ev.centerActor,
      noteType: SUBMISSION_NOTE_TYPES.REVIEWER_ASSIGNMENT,
      contentAr: `تم إسناد مراجعة هذا المستند إلى ${reviewer.fullNameAr}.`,
      linkedVersionNumber: state.version,
      fromStatus,
      toStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    });
    await saveNotification({
      recipient: reviewer,
      type: NOTIFICATION_TYPES.REVIEWER_ASSIGNED,
      titleAr: 'أُسندت إليك مراجعة جديدة',
      bodyAr: `أُسندت إليك مراجعة مستند «${ev.titleAr}» الخاص بـ${target.unitNameAr}.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submissionId,
      eventId: ev.eventId,
      submissionId,
      at: t,
    });
    await saveNotification({
      recipient: director,
      type: NOTIFICATION_TYPES.REVIEWER_ASSIGNED,
      titleAr: 'تم إسناد مراجع لمستندكم',
      bodyAr: `تم إسناد مراجعة مستند «${ev.titleAr}» إلى أحد مراجعي المركز.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submissionId,
      eventId: ev.eventId,
      submissionId,
      at: t,
    });
    await saveAudit(
      ev.centerActor, 'SUBMISSION_REVIEWER_ASSIGNED',
      `إسناد مراجعة مستند «${ev.titleAr}» (${target.unitNameAr}) إلى ${reviewer.fullNameAr}.`,
      POLYMORPHIC_ENTITY_TYPES.SUBMISSION, submissionId, target.faculty._id, t,
      { status: fromStatus }, { status: SUBMISSION_STATUSES.UNDER_REVIEW },
    );
  };

  const doDecide = async (
    toStatus: SubmissionStatus,
    comments: readonly string[],
  ): Promise<void> => {
    const reviewer = state.assignedReviewer as RefUser;
    const fromStatus = state.status;
    state.status = toStatus;
    state.reviewedVersion = state.version;
    state.reviewedBy = reviewer;
    state.reviewedAt = new Date(t);
    await addNote({
      author: reviewer,
      noteType: SUBMISSION_NOTE_TYPES.REVIEW_DECISION,
      contentAr: pick(comments),
      linkedVersionNumber: state.version,
      fromStatus,
      toStatus,
    });
    await notifyStatus(toStatus);
    await saveAudit(
      reviewer, 'SUBMISSION_STATUS_CHANGED',
      `تغيّرت حالة مستند «${ev.titleAr}» (${target.unitNameAr}) إلى «${SUBMISSION_STATUS_LABELS_AR[toStatus]}» بقرار المراجع.`,
      POLYMORPHIC_ENTITY_TYPES.SUBMISSION, submissionId, target.faculty._id, t,
      { status: fromStatus }, { status: toStatus },
    );
  };

  const doFinalApproval = async (): Promise<void> => {
    const fromStatus = state.status;
    state.status = SUBMISSION_STATUSES.FINALLY_APPROVED;
    state.finallyApprovedBy = ev.centerActor;
    state.finallyApprovedAt = new Date(t);
    await addNote({
      author: ev.centerActor,
      noteType: SUBMISSION_NOTE_TYPES.CENTER_DECISION,
      contentAr: pick([
        'تم اعتماد المستند نهائياً بعد استيفاء جميع متطلبات المراجعة والتدقيق.',
        'اعتمد المركز المستند نهائياً، مع الشكر لفريق الجودة بالكلية على الالتزام بمعايير الإعداد والمواعيد.',
        'بعد اكتمال المراجعة واستيفاء الملاحظات، تم الاعتماد النهائي للمستند.',
      ]),
      linkedVersionNumber: state.version,
      fromStatus,
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });
    for (const recipient of [director, state.reviewedBy].filter(Boolean) as RefUser[]) {
      await saveNotification({
        recipient,
        type: NOTIFICATION_TYPES.FINAL_APPROVED,
        titleAr: 'تم الاعتماد النهائي',
        bodyAr: `تم اعتماد مستند «${ev.titleAr}» الخاص بـ${target.unitNameAr} نهائياً.`,
        entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
        entityId: submissionId,
        eventId: ev.eventId,
        submissionId,
        at: t,
      });
    }
    await saveAudit(
      ev.centerActor, 'SUBMISSION_FINALLY_APPROVED',
      `الاعتماد النهائي لمستند «${ev.titleAr}» (${target.unitNameAr}).`,
      POLYMORPHIC_ENTITY_TYPES.SUBMISSION, submissionId, target.faculty._id, t,
      { status: fromStatus }, { status: SUBMISSION_STATUSES.FINALLY_APPROVED },
    );
  };

  const doCenterCancel = async (): Promise<void> => {
    const fromStatus = state.status;
    state.status = SUBMISSION_STATUSES.CANCELLED;
    await addNote({
      author: ev.centerActor,
      noteType: SUBMISSION_NOTE_TYPES.CENTER_DECISION,
      contentAr: pick(CANCEL_REASONS),
      linkedVersionNumber: state.version > 0 ? state.version : null,
      fromStatus,
      toStatus: SUBMISSION_STATUSES.CANCELLED,
    });
    await notifyStatus(SUBMISSION_STATUSES.CANCELLED);
    await saveAudit(
      ev.centerActor, 'SUBMISSION_STATUS_CHANGED',
      `ألغي مطلب مستند «${ev.titleAr}» (${target.unitNameAr}) بقرار من المركز.`,
      POLYMORPHIC_ENTITY_TYPES.SUBMISSION, submissionId, target.faculty._id, t,
      { status: fromStatus }, { status: SUBMISSION_STATUSES.CANCELLED },
    );
  };

  const doRestore = async (): Promise<void> => {
    const fromStatus = state.status;
    state.status = SUBMISSION_STATUSES.REQUIRED;
    await addNote({
      author: ev.centerActor,
      noteType: SUBMISSION_NOTE_TYPES.ADMIN_RECOVERY,
      contentAr: 'تمت استعادة هذا المطلب بعد مراجعة المركز لسبب الإلغاء والتأكد من استمرار الحاجة إلى المستند ضمن ملف الاعتماد.',
      fromStatus,
      toStatus: SUBMISSION_STATUSES.REQUIRED,
    });
    await notifyStatus(SUBMISSION_STATUSES.REQUIRED);
    await saveAudit(
      ev.centerActor, 'SUBMISSION_STATUS_CHANGED',
      `استعادة مطلب مستند «${ev.titleAr}» (${target.unitNameAr}) بعد إلغائه.`,
      POLYMORPHIC_ENTITY_TYPES.SUBMISSION, submissionId, target.faculty._id, t,
      { status: fromStatus }, { status: SUBMISSION_STATUSES.REQUIRED },
    );
  };

  const doConversation = async (): Promise<void> => {
    const [question, answer] = pick(CONVERSATION_PAIRS);
    await addNote({
      author: director,
      noteType: SUBMISSION_NOTE_TYPES.CONVERSATION,
      contentAr: question,
      linkedVersionNumber: state.version > 0 ? state.version : null,
    });
    await saveNotification({
      recipient: ev.centerActor,
      type: NOTIFICATION_TYPES.NOTE_ADDED,
      titleAr: 'استفسار جديد من وحدة الجودة',
      bodyAr: `أضافت ${target.unitNameAr} ملاحظة على مستند «${ev.titleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submissionId,
      eventId: ev.eventId,
      submissionId,
      at: t,
    });
    advance(3, 26);
    await addNote({
      author: ev.centerActor,
      noteType: SUBMISSION_NOTE_TYPES.CONVERSATION,
      contentAr: answer,
      linkedVersionNumber: state.version > 0 ? state.version : null,
    });
    await saveNotification({
      recipient: director,
      type: NOTIFICATION_TYPES.NOTE_ADDED,
      titleAr: 'رد المركز على استفساركم',
      bodyAr: `رد مركز الجودة على ملاحظتكم بشأن مستند «${ev.titleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: submissionId,
      eventId: ev.eventId,
      submissionId,
      at: t,
    });
  };

  const uploadDelay = (): void => {
    if (slot.path === 'UNDER_REVIEW_FLAGGED') advance(2, 26);
    else advance(4, 110);
  };

  switch (slot.path) {
    case 'DRAFT':
    case 'REQUIRED':
      break;
    case 'READY':
      uploadDelay();
      await doUpload();
      break;
    case 'UNDER_REVIEW':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      break;
    case 'UNDER_REVIEW_FLAGGED':
      uploadDelay();
      await doUpload();
      advance(2, 20);
      await doAssign(world.inactiveReviewer);
      world.flaggedSubmissionIds.push(submissionId);
      break;
    case 'REVIEWED':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.REVIEWED, REVIEW_APPROVED_COMMENTS);
      break;
    case 'NEEDS_MOD':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      break;
    case 'NEEDS_MOD_AGAIN':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      advance(10, 110);
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      break;
    case 'LOOP_UNDER':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      advance(10, 110);
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      advance(10, 110);
      await doUpload();
      advance(3, 44);
      await doAssign();
      break;
    case 'REJECTED':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.REJECTED, REJECT_COMMENTS);
      break;
    case 'APPROVED_FAST':
      uploadDelay();
      await doUpload();
      if (rand() < 0.3) {
        advance(2, 20);
        await doConversation();
      }
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.REVIEWED, REVIEW_APPROVED_COMMENTS);
      advance(4, 66);
      await doFinalApproval();
      break;
    case 'APPROVED_SLOW':
      uploadDelay();
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.NEEDS_MODIFICATION, NEEDS_MOD_COMMENTS);
      advance(10, 110);
      await doUpload();
      advance(3, 44);
      await doAssign();
      advance(6, 90);
      await doDecide(SUBMISSION_STATUSES.REVIEWED, REVIEW_APPROVED_COMMENTS);
      advance(4, 66);
      await doFinalApproval();
      break;
    case 'CANCELLED_EARLY':
      advance(10, 90);
      await doCenterCancel();
      break;
    case 'CANCELLED_AFTER_UPLOAD':
      uploadDelay();
      await doUpload();
      advance(4, 40);
      await doCenterCancel();
      break;
    case 'RESTORED_UNDER_REVIEW':
      advance(10, 90);
      await doCenterCancel();
      advance(20, 90);
      await doRestore();
      advance(6, 60);
      await doUpload();
      advance(3, 44);
      await doAssign();
      break;
    default:
      break;
  }

  await new SubmissionModel({
    _id: submissionId,
    eventId: ev.eventId,
    targetType: target.targetType,
    facultyId: target.faculty._id,
    programId: target.program ? target.program._id : null,
    status: state.status,
    currentVersionNumber: state.version,
    currentVersionId: state.currentVersionId,
    assignedReviewerId: state.assignedReviewer ? state.assignedReviewer._id : null,
    previousReviewerId: state.previousReviewer ? state.previousReviewer._id : null,
    requiresReviewerReassignment: false,
    reviewedVersionNumber: state.reviewedVersion,
    reviewedByReviewerId: state.reviewedBy ? state.reviewedBy._id : null,
    reviewedAt: state.reviewedAt,
    finallyApprovedById: state.finallyApprovedBy ? state.finallyApprovedBy._id : null,
    finallyApprovedAt: state.finallyApprovedAt,
    lastUploadedAt: state.lastUploadedAt,
    createdAt: slotCreatedAt,
    updatedAt: state.lastActionAt,
  }).save({ timestamps: false });
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

const WIPE_COLLECTIONS = [
  'users', 'faculties', 'programs', 'events', 'submissions',
  'document_versions', 'submission_notes', 'notifications', 'audit_logs',
  'checklist_file_versions', 'checklist_slots', 'checklist_sync_state',
  'training_attachments', 'training_courses', 'training_evaluations',
];

async function wipeDatabase(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database connection is not ready.');
  for (const name of WIPE_COLLECTIONS) {
    await db.collection(name).deleteMany({});
  }
}

async function wipeSeededStorage(env: ReturnType<typeof loadEnv>): Promise<void> {
  const root = resolveLocalStorageDir(env.STORAGE_LOCAL_DIR);
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (
      /^\d{4}$/.test(entry.name) ||
      entry.name === 'checklist' ||
      entry.name === 'training'
    ) {
      await fs.rm(path.join(root, entry.name), { recursive: true, force: true });
    }
  }
}

function toRefUser(doc: {
  _id: Types.ObjectId;
  fullNameAr: string;
  email: string;
  role: string;
  jobTitleAr: string;
}): RefUser {
  return {
    _id: doc._id,
    fullNameAr: doc.fullNameAr,
    email: doc.email,
    role: doc.role,
    jobTitleAr: doc.jobTitleAr,
  };
}

export async function seedProductionData(): Promise<void> {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_PRODUCTION_SEED !== 'true'
  ) {
    throw new Error(
      'Refusing to run the destructive production-demo seed with NODE_ENV=production. ' +
        'Set ALLOW_PRODUCTION_SEED=true explicitly if this is really a demo database.',
    );
  }
  const env = loadEnv();
  const seedPassword = resolveSeedPassword();
  const seedPasswordHash = await bcrypt.hash(seedPassword, 10);
  const storage = new LocalDiskStorageProvider();
  await wipeDatabase();
  await wipeSeededStorage(env);

  // Base institutional data (same accounts as the standard seed).
  await seedInstitutionalData(seedPassword);
  const setupDate = daysAgo(95, 9);
  const db = mongoose.connection.db as NonNullable<typeof mongoose.connection.db>;
  for (const coll of ['faculties', 'programs', 'users']) {
    await db.collection(coll).updateMany({}, { $set: { createdAt: setupDate, updatedAt: setupDate } });
  }

  const facultyDocs = await FacultyModel.find().lean();
  const faculties = new Map<string, RefUnit>();
  const facultyCodeById = new Map<string, string>();
  for (const f of facultyDocs) {
    faculties.set(f.code, { _id: f._id, nameAr: f.nameAr });
    facultyCodeById.set(String(f._id), f.code);
  }
  const sysAdminDoc = await UserModel.findOne({ email: 'admin@mnu.edu.eg' }).lean();
  if (!sysAdminDoc) throw new Error('Base seed did not create the system admin.');
  const sysAdmin = toRefUser(sysAdminDoc);

  // Extra faculties.
  for (const def of EXTRA_FACULTIES) {
    const doc = await new FacultyModel({
      nameAr: def.nameAr,
      code: def.code,
      descriptionAr: def.descriptionAr,
      isActive: true,
      createdById: sysAdmin._id,
      createdAt: daysAgo(94, 10),
      updatedAt: daysAgo(94, 10),
    }).save({ timestamps: false });
    faculties.set(def.code, { _id: doc._id, nameAr: def.nameAr });
    facultyCodeById.set(String(doc._id), def.code);
  }

  // Programs (base + extra).
  const programs = new Map<string, RefUnit & { facultyCode: string }>();
  const addProgram = (code: string, nameAr: string, facultyCode: string, progId: Types.ObjectId) => {
    programs.set(code, { _id: progId, nameAr, facultyCode });
  };
  for (const p of await ProgramModel.find().lean()) {
    addProgram(p.code, p.nameAr, facultyCodeById.get(String(p.facultyId)) as string, p._id);
  }
  for (const def of EXTRA_PROGRAMS) {
    const faculty = faculties.get(def.facultyCode) as RefUnit;
    const doc = await new ProgramModel({
      facultyId: faculty._id,
      nameAr: def.nameAr,
      code: def.code,
      degreeTypeAr: 'بكالوريوس',
      isActive: true,
      createdById: sysAdmin._id,
      createdAt: daysAgo(94, 11),
      updatedAt: daysAgo(94, 11),
    }).save({ timestamps: false });
    addProgram(def.code, def.nameAr, def.facultyCode, doc._id);
  }

  // Users (base + extra).
  const baseUsers = await UserModel.find().lean();
  const userByEmail = new Map(baseUsers.map((u) => [u.email, toRefUser(u)]));
  const passwordHash = seedPasswordHash;
  for (const def of EXTRA_USERS) {
    const doc = await new UserModel({
      fullNameAr: def.fullNameAr,
      email: def.email,
      passwordHash,
      role: def.role,
      jobTitleAr: def.jobTitleAr,
      facultyId: def.facultyCode ? (faculties.get(def.facultyCode) as RefUnit)._id : null,
      isActive: true,
      createdAt: daysAgo(93, 9),
      updatedAt: daysAgo(93, 9),
    }).save({ timestamps: false });
    userByEmail.set(def.email, toRefUser(doc.toObject()));
  }

  const world: World = {
    storage,
    sysAdmin,
    director: userByEmail.get('center.director@mnu.edu.eg') as RefUser,
    deputy: userByEmail.get('center.deputy@mnu.edu.eg') as RefUser,
    unitDirectors: new Map(),
    reviewers: [],
    inactiveReviewer: userByEmail.get('reviewer5@mnu.edu.eg') as RefUser,
    faculties,
    programs,
    reviewerCursor: 0,
    flaggedSubmissionIds: [],
  };
  const directorByFacultyEmail: Record<string, string> = {
    ENG: 'eng.quality@mnu.edu.eg',
    MED: 'med.quality@mnu.edu.eg',
    ARTS: 'arts.quality@mnu.edu.eg',
    DENT: 'dent.quality@mnu.edu.eg',
    PHARM: 'pharm.quality@mnu.edu.eg',
    NURS: 'nurs.quality@mnu.edu.eg',
    AHST: 'ahst.quality@mnu.edu.eg',
    ECON: 'econ.quality@mnu.edu.eg',
  };
  for (const [code, email] of Object.entries(directorByFacultyEmail)) {
    world.unitDirectors.set(code, userByEmail.get(email) as RefUser);
  }
  for (const email of ['reviewer1@mnu.edu.eg', 'reviewer2@mnu.edu.eg', 'reviewer3@mnu.edu.eg', 'reviewer4@mnu.edu.eg']) {
    world.reviewers.push(userByEmail.get(email) as RefUser);
  }

  // Setup audit trail (structure + accounts creation, ~95 days ago).
  for (const [code, fac] of faculties) {
    await saveAudit(sysAdmin, 'FACULTY_CREATED', `إنشاء كلية «${fac.nameAr}» (${code}) ضمن التهيئة الأولية للمنصة.`,
      POLYMORPHIC_ENTITY_TYPES.FACULTY, fac._id, fac._id, daysAgo(95, 10));
  }
  for (const [code, prog] of programs) {
    await saveAudit(sysAdmin, 'PROGRAM_CREATED', `إنشاء برنامج «${prog.nameAr}» (${code}).`,
      POLYMORPHIC_ENTITY_TYPES.PROGRAM, prog._id, (faculties.get(prog.facultyCode) as RefUnit)._id, daysAgo(95, 11));
  }
  for (const user of userByEmail.values()) {
    if (user._id.equals(sysAdmin._id)) continue;
    await saveAudit(sysAdmin, 'USER_CREATED', `إنشاء حساب «${user.fullNameAr}» بدور ${user.jobTitleAr}.`,
      POLYMORPHIC_ENTITY_TYPES.USER, user._id, null, daysAgo(94, 12));
  }

  // Events + journeys.
  for (const def of EVENT_DEFS) {
    const centerActor = def.createdByDeputy ? world.deputy : world.director;
    const createdAt = daysAgo(def.createdDaysAgo, 9);
    const publishedAt =
      def.publishDelayHours === null
        ? null
        : new Date(createdAt.getTime() + def.publishDelayHours * HOUR_MS);
    const closedAt = def.closedDaysAgo !== undefined ? daysAgo(def.closedDaysAgo, 15) : null;

    let targetFacultyId: Types.ObjectId | null = null;
    let targetProgramId: Types.ObjectId | null = null;
    if (def.scope === EVENT_SCOPES.SINGLE_FACULTY) {
      targetFacultyId = (faculties.get(def.targetFacultyCode as string) as RefUnit)._id;
    } else if (def.scope === EVENT_SCOPES.SINGLE_PROGRAM) {
      const prog = programs.get(def.targetProgramCode as string) as RefUnit & { facultyCode: string };
      targetProgramId = prog._id;
      targetFacultyId = (faculties.get(prog.facultyCode) as RefUnit)._id;
    }

    const allowedFormats = def.allowedFormats ?? [
      ALLOWED_FILE_FORMATS.PDF,
      ALLOWED_FILE_FORMATS.DOCX,
      ALLOWED_FILE_FORMATS.XLSX,
    ];

    const eventDoc = await new EventModel({
      titleAr: def.titleAr,
      documentCategoryAr: def.documentCategoryAr,
      descriptionAr: def.descriptionAr,
      dueDate: daysFromNow(def.dueOffsetDays),
      priority: def.priority,
      scope: def.scope,
      targetFacultyId,
      targetProgramId,
      allowedFormats,
      maxFileSizeMb: 25,
      isVisibleToUnits: publishedAt !== null,
      hasBeenPublished: publishedAt !== null,
      firstPublishedAt: publishedAt,
      isClosed: closedAt !== null,
      closedAt,
      closedById: closedAt ? world.director._id : null,
      standardRef:
        def.key === 'E1'
          ? { standardCode: 'QA-INST-01', domainNameAr: 'القيادة والحوكمة' }
          : def.key === 'E6'
            ? { standardCode: 'QA-PROG-07', domainNameAr: 'التعليم والتعلم' }
            : null,
      createdById: centerActor._id,
      createdAt,
      updatedAt: closedAt ?? publishedAt ?? createdAt,
    }).save({ timestamps: false });

    await saveAudit(centerActor, 'EVENT_CREATED', `إنشاء حدث رفع «${def.titleAr}».`,
      POLYMORPHIC_ENTITY_TYPES.EVENT, eventDoc._id, null, createdAt);
    if (publishedAt) {
      await saveAudit(centerActor, 'EVENT_PUBLISHED', `نشر حدث «${def.titleAr}» وإتاحته لوحدات الجودة.`,
        POLYMORPHIC_ENTITY_TYPES.EVENT, eventDoc._id, null, publishedAt);
    }

    const evCtx: EventCtx = {
      eventId: eventDoc._id,
      titleAr: def.titleAr,
      categoryAr: def.documentCategoryAr,
      centerActor,
      publishedAt,
      createdAt,
      closedAt,
      allowedFormats,
    };

    for (const slot of def.slots) {
      let target: SlotTarget;
      if (def.scope === EVENT_SCOPES.ALL_PROGRAMS || def.scope === EVENT_SCOPES.SINGLE_PROGRAM) {
        const prog = programs.get(slot.targetCode) as RefUnit & { facultyCode: string };
        target = {
          targetType: SUBMISSION_TARGET_TYPES.PROGRAM,
          facultyCode: prog.facultyCode,
          faculty: faculties.get(prog.facultyCode) as RefUnit,
          program: prog,
          unitNameAr: prog.nameAr,
        };
      } else {
        const fac = faculties.get(slot.targetCode) as RefUnit;
        target = {
          targetType: SUBMISSION_TARGET_TYPES.FACULTY,
          facultyCode: slot.targetCode,
          faculty: fac,
          program: null,
          unitNameAr: fac.nameAr,
        };
      }
      await runJourney(world, evCtx, slot, target);
    }

    if (closedAt) {
      await saveAudit(world.director, 'EVENT_CLOSED', `إغلاق حدث «${def.titleAr}» بعد اكتمال مراجعة جميع المطالبات.`,
        POLYMORPHIC_ENTITY_TYPES.EVENT, eventDoc._id, null, closedAt);
    }
  }

  // Reviewer deactivation story (10 days ago): flag + alerts.
  const deactivationAt = daysAgo(10, 9);
  await db.collection('users').updateOne(
    { _id: world.inactiveReviewer._id },
    { $set: { isActive: false, tokenVersion: 1, updatedAt: deactivationAt } },
  );
  if (world.flaggedSubmissionIds.length > 0) {
    await db.collection('submissions').updateMany(
      { _id: { $in: world.flaggedSubmissionIds } },
      { $set: { requiresReviewerReassignment: true, updatedAt: deactivationAt } },
    );
  }
  await saveAudit(sysAdmin, 'USER_DEACTIVATED', `تعطيل حساب المراجع «${world.inactiveReviewer.fullNameAr}» لانتهاء تكليفه بالمراجعة.`,
    POLYMORPHIC_ENTITY_TYPES.USER, world.inactiveReviewer._id, null, deactivationAt);
  for (const center of [world.director, world.deputy]) {
    await saveNotification({
      recipient: center,
      type: NOTIFICATION_TYPES.REVIEWER_DEACTIVATED_ALERT,
      titleAr: 'تنبيه عاجل: مراجع غير نشط',
      bodyAr: `المراجع ${world.inactiveReviewer.fullNameAr} لم يعد نشطاً، وتوجد مستندات قيد المراجعة مسندة إليه تحتاج إلى إعادة إسناد.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: world.inactiveReviewer._id,
      eventId: null,
      submissionId: null,
      at: deactivationAt,
    });
  }

  // Recent login activity + lastLoginAt for active users.
  const allUsers = await UserModel.find().lean();
  for (const u of allUsers) {
    if (!u.isActive) continue;
    const ref = toRefUser(u);
    const loginCount = randInt(2, 5);
    for (let i = 0; i < loginCount; i += 1) {
      await saveAudit(ref, 'AUTH_LOGIN_SUCCESS', `تسجيل دخول ناجح إلى المنصة بواسطة «${ref.fullNameAr}».`,
        POLYMORPHIC_ENTITY_TYPES.AUTH, ref._id, null, daysAgo(randInt(0, 9), randInt(8, 15)));
    }
    await db.collection('users').updateOne(
      { _id: u._id },
      { $set: { lastLoginAt: daysAgo(randInt(0, 2), randInt(8, 16)) } },
    );
  }

  // Summary.
  const [facCount, progCount, userCount, eventCount, subCount, verCount, noteCount, notifCount, auditCount] =
    await Promise.all([
      FacultyModel.countDocuments(),
      ProgramModel.countDocuments(),
      UserModel.countDocuments(),
      EventModel.countDocuments(),
      SubmissionModel.countDocuments(),
      DocumentVersionModel.countDocuments(),
      SubmissionNoteModel.countDocuments(),
      NotificationModel.countDocuments(),
      AuditLogModel.countDocuments(),
    ]);
  const byStatus = await SubmissionModel.aggregate<{ _id: string; count: number }>([
    { $group: { _id: '$status', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  console.info('──────────────────────────────────────────────');
  console.info('[seed:production] Production-like demo data ready:');
  console.info(`  Faculties: ${facCount} | Programs: ${progCount} | Users: ${userCount}`);
  console.info(`  Events: ${eventCount} | Submissions: ${subCount} | Versions (files): ${verCount}`);
  console.info(`  Notes: ${noteCount} | Notifications: ${notifCount} | Audit entries: ${auditCount}`);
  console.info('  Submissions by status:');
  for (const row of byStatus) {
    console.info(`    ${SUBMISSION_STATUS_LABELS_AR[row._id as SubmissionStatus]} (${row._id}): ${row.count}`);
  }
  console.info('──────────────────────────────────────────────');
}

async function runCli(): Promise<void> {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI);
  try {
    await seedProductionData();
  } finally {
    await disconnectDatabase();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void runCli().catch((err: unknown) => {
    console.error('[seed:production] Failed:', err);
    process.exit(1);
  });
}
