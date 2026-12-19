import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  CHECKLIST_STATUSES,
  checklistDeadlineState,
  type ChecklistFacultyPageDto,
  type ChecklistItemEditResultDto,
  type ChecklistSlotDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import { ChecklistItemModel } from '../modules/checklist/checklist-item.model.js';
import { ChecklistReminderLogModel } from '../modules/checklist/checklist-reminder-log.model.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { waitForOutboxIdle } from '../modules/outbox/outbox.service.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function pdfBuffer(tag = 'v1'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

/** Cairo calendar date offset by N days, as YYYY-MM-DD. */
function cairoDatePlus(days: number): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** Minimal ZIP reader (central directory) for content assertions. */
function readZip(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThan(-1);
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString('utf8');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(
      dataStart,
      dataStart + compressedSize,
    );
    entries.set(
      name,
      method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed),
    );
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

describe('extras round: optional deadline, report, zip', () => {
  let mongod: MongoMemoryServer;
  let app: Express;
  let tempStorageDir: string;

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/demo-login')
      .send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  async function facultyId(code: string): Promise<string> {
    const faculty = await FacultyModel.findOne({ code }).orFail();
    return faculty._id.toHexString();
  }

  async function facultyPage(
    token: string,
    code: string,
  ): Promise<ChecklistFacultyPageDto> {
    const res = await request(app)
      .get(`/api/checklist/faculties/${await facultyId(code)}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.data as ChecklistFacultyPageDto;
  }

  function slotByKey(
    page: ChecklistFacultyPageDto,
    itemKey: string,
    subKey = '',
  ): ChecklistSlotDto {
    const slot = page.slots.find(
      (s) => s.itemKey === itemKey && s.subKey === subKey,
    );
    expect(slot, `slot ${itemKey}|${subKey}`).toBeDefined();
    return slot!;
  }

  async function upload(
    token: string,
    slotId: string,
    tag: string,
  ): Promise<void> {
    const res = await request(app)
      .post(`/api/checklist/slots/${slotId}/upload`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', pdfBuffer(tag), `ملف-${tag}.pdf`);
    expect(res.status).toBe(201);
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'qms-extras-storage-'),
    );
    process.env.STORAGE_LOCAL_DIR = tempStorageDir;
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
    process.env.ENABLE_DEMO_LOGIN = 'true';
    await seedInstitutionalData();
  });

  it('deadline: optional by default, set/change/clear, scope all, notify + audit, % untouched', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const page = await facultyPage(centerToken, 'ENG');
    // No deadline anywhere until the centre chooses one.
    expect(page.slots.every((slot) => slot.deadlineAt === null)).toBe(true);
    expect(page.items.every((item) => item.deadlineAt === null)).toBe(true);
    const percentBefore = page.counts.percentage;

    const item = page.items.find((i) => i.itemKey === 'self-study')!;
    const deadline = cairoDatePlus(10);
    const set = await request(app)
      .patch(`/api/checklist/items/${item.id}/deadline`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ deadlineAt: deadline, scope: 'faculty' });
    expect(set.status).toBe(200);
    const setResult = set.body.data as ChecklistItemEditResultDto;
    expect(setResult.action).toBe('deadline');
    expect(setResult.results[0].status).toBe('done');
    await waitForOutboxIdle();

    const engPage = await facultyPage(engToken, 'ENG');
    expect(slotByKey(engPage, 'self-study').deadlineAt).toContain(deadline);
    expect(engPage.counts.percentage).toBe(percentBefore);
    // Other faculties untouched with faculty scope.
    const medPage = await facultyPage(centerToken, 'MED');
    expect(slotByKey(medPage, 'self-study').deadlineAt).toBeNull();

    const notifications = await NotificationModel.find({
      type: 'CHECKLIST_DEADLINE_CHANGED',
    }).lean();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].bodyAr).toContain('الدراسة الذاتية');
    const audits = await AuditLogModel.find({
      action: 'CHECKLIST_ITEM_DEADLINE_SET',
    }).lean();
    expect(audits).toHaveLength(1);

    // Faculty manager cannot set deadlines.
    const forbidden = await request(app)
      .patch(`/api/checklist/items/${item.id}/deadline`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ deadlineAt: cairoDatePlus(3), scope: 'faculty' });
    expect(forbidden.status).toBe(403);

    // Scope all: every faculty gets it; already-set faculty is skipped
    // only when the value is identical.
    const setAll = await request(app)
      .patch(`/api/checklist/items/${item.id}/deadline`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ deadlineAt: deadline, scope: 'all' });
    expect(setAll.status).toBe(200);
    const allResult = setAll.body.data as ChecklistItemEditResultDto;
    expect(
      allResult.results.filter((r) => r.status === 'done').length,
    ).toBeGreaterThan(0);
    const medAfter = await facultyPage(centerToken, 'MED');
    expect(slotByKey(medAfter, 'self-study').deadlineAt).toContain(deadline);
    await waitForOutboxIdle();

    // Clear it again (faculty scope): back to no deadline at all.
    const clear = await request(app)
      .patch(`/api/checklist/items/${item.id}/deadline`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ deadlineAt: null, scope: 'faculty' });
    expect(clear.status).toBe(200);
    await waitForOutboxIdle();
    const clearedPage = await facultyPage(engToken, 'ENG');
    expect(slotByKey(clearedPage, 'self-study').deadlineAt).toBeNull();
    const clearAudits = await AuditLogModel.find({
      action: 'CHECKLIST_ITEM_DEADLINE_CLEARED',
    }).lean();
    expect(clearAudits.length).toBeGreaterThan(0);

    // Add-item can carry an optional deadline; omitting it stays null.
    const engId = await facultyId('ENG');
    const added = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'خطة خدمة المجتمع',
        itemType: 'single',
        deadlineAt: cairoDatePlus(20),
        scope: 'faculty',
      });
    expect(added.status).toBe(201);
    const addedNoDeadline = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'محضر مجلس الكلية',
        itemType: 'single',
        scope: 'faculty',
      });
    expect(addedNoDeadline.status).toBe(201);
    const finalPage = await facultyPage(centerToken, 'ENG');
    const withDeadline = finalPage.items.find(
      (i) => i.titleAr === 'خطة خدمة المجتمع',
    )!;
    const withoutDeadline = finalPage.items.find(
      (i) => i.titleAr === 'محضر مجلس الكلية',
    )!;
    expect(withDeadline.deadlineAt).toContain(cairoDatePlus(20));
    expect(withoutDeadline.deadlineAt).toBeNull();
  });

  it('overdue logic: only missing/needs-modification alarm', () => {
    const past = `${cairoDatePlus(-2)}T12:00:00.000Z`;
    expect(
      checklistDeadlineState({
        deadlineAt: past,
        status: CHECKLIST_STATUSES.MISSING,
      }).state,
    ).toBe('overdue');
    expect(
      checklistDeadlineState({
        deadlineAt: past,
        status: CHECKLIST_STATUSES.NEEDS_MODIFICATION,
      }).state,
    ).toBe('overdue');
    expect(
      checklistDeadlineState({
        deadlineAt: past,
        status: CHECKLIST_STATUSES.WAITING_REVIEW,
      }).state,
    ).toBe('waiting-review');
    expect(
      checklistDeadlineState({
        deadlineAt: past,
        status: CHECKLIST_STATUSES.APPROVED,
      }).state,
    ).toBe('approved');
    expect(
      checklistDeadlineState({
        deadlineAt: null,
        status: CHECKLIST_STATUSES.MISSING,
      }).state,
    ).toBe('none');
  });

  it('reminders: 7d/1d/overdue fire once via reads, never duplicate, skip waiting/approved', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const page = await facultyPage(centerToken, 'ENG');
    const itemId = (key: string) =>
      page.items.find((i) => i.itemKey === key)!.id;

    // self-study: deadline in 5 days, still missing -> 7d reminder.
    // student-guide: deadline tomorrow, missing -> 1d reminder.
    // training-plan: deadline passed, missing -> overdue reminder.
    // teaching-strategies: deadline passed but uploaded (waiting) -> none.
    await upload(
      engToken,
      slotByKey(page, 'teaching-strategies').id,
      'waiting',
    );
    for (const [key, days] of [
      ['self-study', 5],
      ['student-guide', 1],
      ['training-plan', -1],
      ['teaching-strategies', -1],
    ] as const) {
      const res = await request(app)
        .patch(`/api/checklist/items/${itemId(key)}/deadline`)
        .set('Authorization', `Bearer ${centerToken}`)
        .send({ deadlineAt: cairoDatePlus(days), scope: 'faculty' });
      expect(res.status).toBe(200);
    }
    await waitForOutboxIdle();
    await NotificationModel.deleteMany({});

    // Faculty page read sweeps.
    await facultyPage(engToken, 'ENG');
    let reminders = await NotificationModel.find({
      type: 'CHECKLIST_DEADLINE_REMINDER',
    }).lean();
    expect(reminders).toHaveLength(3);
    const bodies = reminders.map((r) => r.bodyAr).join('\n');
    expect(bodies).toContain('الدراسة الذاتية');
    expect(bodies).toContain('دليل الطالب');
    expect(bodies).toContain('الخطة التدريبية');
    expect(bodies).not.toContain('استراتيجيات التعليم');

    // Repeated reads (page + notifications list) never duplicate.
    await facultyPage(engToken, 'ENG');
    const list = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${engToken}`);
    expect(list.status).toBe(200);
    reminders = await NotificationModel.find({
      type: 'CHECKLIST_DEADLINE_REMINDER',
    }).lean();
    expect(reminders).toHaveLength(3);
    expect(await ChecklistReminderLogModel.countDocuments()).toBe(3);

    // Moving a deadline re-arms its reminder for the new date.
    const moved = await request(app)
      .patch(`/api/checklist/items/${itemId('self-study')}/deadline`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ deadlineAt: cairoDatePlus(2), scope: 'faculty' });
    expect(moved.status).toBe(200);
    await waitForOutboxIdle();
    await facultyPage(engToken, 'ENG');
    reminders = await NotificationModel.find({
      type: 'CHECKLIST_DEADLINE_REMINDER',
    }).lean();
    expect(reminders).toHaveLength(4);
  });

  it('report PDF + Excel: content, permissions, audit', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const page = await facultyPage(engToken, 'ENG');
    await upload(engToken, slotByKey(page, 'self-study').id, 'report');
    const item = (await facultyPage(centerToken, 'ENG')).items.find(
      (i) => i.itemKey === 'student-guide',
    )!;
    await request(app)
      .patch(`/api/checklist/items/${item.id}/deadline`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ deadlineAt: cairoDatePlus(-3), scope: 'faculty' });
    await waitForOutboxIdle();

    const pdf = await request(app)
      .get(`/api/checklist/faculties/${engId}/report.pdf`)
      .set('Authorization', `Bearer ${centerToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((pdf.body as Buffer).length).toBeGreaterThan(20_000);

    const excel = await request(app)
      .get(`/api/checklist/faculties/${engId}/report.xlsx`)
      .set('Authorization', `Bearer ${engToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(excel.status).toBe(200);
    expect((excel.body as Buffer).subarray(0, 2).toString()).toBe('PK');

    // Read the workbook back: title, summary, status + overdue cells.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(excel.body as Buffer);
    const sheet = workbook.worksheets[0];
    expect(String(sheet.getRow(1).getCell(1).value)).toContain(
      'منصة مركز ضمان الجودة',
    );
    expect(String(sheet.getRow(2).getCell(1).value)).toContain(
      'نسبة الاعتماد',
    );
    const allText: string[] = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => allText.push(String(cell.value ?? ''))),
    );
    expect(allText.join(' ')).toContain('الدراسة الذاتية');
    expect(allText.join(' ')).toContain('متأخر');
    expect(sheet.autoFilter).toBeTruthy();

    // Reviewer may read the report; another faculty may not.
    const reviewerPdf = await request(app)
      .get(`/api/checklist/faculties/${engId}/report.xlsx`)
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(reviewerPdf.status).toBe(200);
    const foreign = await request(app)
      .get(`/api/checklist/faculties/${engId}/report.pdf`)
      .set('Authorization', `Bearer ${medToken}`);
    expect(foreign.status).toBe(403);

    await waitForOutboxIdle();
    expect(
      await AuditLogModel.countDocuments({
        action: 'CHECKLIST_REPORT_PDF_DOWNLOADED',
      }),
    ).toBe(1);
    expect(
      await AuditLogModel.countDocuments({
        action: 'CHECKLIST_REPORT_EXCEL_DOWNLOADED',
      }),
    ).toBe(2);
  }, 120_000);

  it('zip: current files in item folders + manifest with missing, permissions, audit', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const page = await facultyPage(engToken, 'ENG');
    await upload(engToken, slotByKey(page, 'self-study').id, 'old');
    await upload(engToken, slotByKey(page, 'self-study').id, 'current');
    const annual = page.slots.find(
      (s) => s.itemKey === 'annual-report' && s.subKey,
    )!;
    await upload(engToken, annual.id, 'annual');

    const zip = await request(app)
      .get(`/api/checklist/faculties/${engId}/files.zip`)
      .set('Authorization', `Bearer ${engToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(zip.status).toBe(200);
    expect(zip.headers['content-type']).toContain('application/zip');

    const entries = readZip(zip.body as Buffer);
    const names = [...entries.keys()];
    // Current version only, inside its item folder.
    const selfStudy = names.filter((name) => name.includes('الدراسة الذاتية'));
    expect(selfStudy).toHaveLength(1);
    expect(entries.get(selfStudy[0])!.toString()).toContain('QMS-current');
    // Yearly sub-slot carries its year label.
    const annualEntry = names.find((name) =>
      name.includes('التقارير السنوية'),
    )!;
    expect(annualEntry).toContain(annual.subKey);
    // Manifest lists filed + missing items.
    const manifest = entries.get('قائمة الملفات.txt')!.toString('utf8');
    expect(manifest).toContain('الدراسة الذاتية');
    expect(manifest).toContain('لسه ما اترفعش ملف');
    expect(manifest).toContain('دليل الطالب');

    // Centre may zip any faculty; reviewer and other faculties may not.
    const centreZip = await request(app)
      .get(`/api/checklist/faculties/${engId}/files.zip`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(centreZip.status).toBe(200);
    const reviewerZip = await request(app)
      .get(`/api/checklist/faculties/${engId}/files.zip`)
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(reviewerZip.status).toBe(403);
    const foreignZip = await request(app)
      .get(`/api/checklist/faculties/${engId}/files.zip`)
      .set('Authorization', `Bearer ${medToken}`);
    expect(foreignZip.status).toBe(403);

    await waitForOutboxIdle();
    expect(
      await AuditLogModel.countDocuments({
        action: 'CHECKLIST_FILES_ZIP_DOWNLOADED',
      }),
    ).toBe(2);
    // Item definitions were not disturbed by downloads.
    expect(await ChecklistItemModel.countDocuments()).toBeGreaterThan(0);
  });
});
