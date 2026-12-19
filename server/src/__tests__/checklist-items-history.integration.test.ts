import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
  type ChecklistFacultyPageDto,
  type ChecklistItemEditResultDto,
  type ChecklistSlotDto,
  type ChecklistVersionDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import { ChecklistItemModel } from '../modules/checklist/checklist-item.model.js';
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

describe('core round: version history + centre edits checklist items', () => {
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
      path.join(os.tmpdir(), 'qms-items-storage-'),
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

  it('history: every version with outcome, centre note, uploader, order, open old version, permissions', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');

    const page = await facultyPage(engToken, 'ENG');
    const slot = slotByKey(page, 'self-study');
    expect(slot.versionCount).toBe(0);

    // Empty history is a clean empty list.
    const empty = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toEqual([]);

    await upload(engToken, slot.id, 'v1');
    const modify = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ noteAr: 'حدّثوا أعداد الطلاب' });
    expect(modify.status).toBe(200);

    await upload(engToken, slot.id, 'v2');
    const approve = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({});
    expect(approve.status).toBe(200);

    // Replacing an approved file keeps v2 marked approved in history.
    await upload(engToken, slot.id, 'v3');

    const history = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(history.status).toBe(200);
    const versions = history.body.data as ChecklistVersionDto[];
    expect(versions.map((v) => v.versionNumber)).toEqual([3, 2, 1]);
    expect(versions[0].isCurrent).toBe(true);
    expect(versions[0].outcome).toBe('WAITING_REVIEW');
    expect(versions[1].isCurrent).toBe(false);
    expect(versions[1].outcome).toBe('APPROVED');
    expect(versions[2].outcome).toBe('MODIFICATION_REQUESTED');
    expect(versions[2].reviewNoteAr).toContain('أعداد الطلاب');
    expect(versions[2].reviewedByNameAr).toBeTruthy();
    expect(versions[2].uploadedByNameAr).toBeTruthy();
    expect(versions[2].originalFilename).toContain('v1');

    const pageAfter = await facultyPage(engToken, 'ENG');
    expect(slotByKey(pageAfter, 'self-study').versionCount).toBe(3);

    // Open an old version file.
    const oldFile = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/1/file`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(oldFile.status).toBe(200);
    expect(oldFile.headers['content-type']).toContain('application/pdf');

    // Another faculty cannot read the history; reviewer can (read-only).
    const foreign = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions`)
      .set('Authorization', `Bearer ${medToken}`);
    expect(foreign.status).toBe(403);
    const reviewer = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions`)
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(reviewer.status).toBe(200);
  });

  it('add single item to one faculty: slot + percentage + notification + audit; faculty cannot edit', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const before = await facultyPage(centerToken, 'ENG');
    expect(before.permissions.canEditItems).toBe(true);
    expect(before.items).toHaveLength(12);
    expect(before.counts.total).toBe(17);

    const forbidden = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ titleAr: 'بند من الكلية', itemType: 'single', scope: 'faculty' });
    expect(forbidden.status).toBe(403);

    const added = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'خطة خدمة المجتمع',
        itemType: 'single',
        scope: 'faculty',
      });
    expect(added.status).toBe(201);
    const result = added.body.data as ChecklistItemEditResultDto;
    expect(result.results).toHaveLength(1);
    expect(result.results[0].status).toBe('done');
    expect(result.results[0].slotCount).toBe(1);

    const after = await facultyPage(centerToken, 'ENG');
    expect(after.counts.total).toBe(18);
    expect(after.items).toHaveLength(13);
    const newSlot = after.slots.find(
      (s) => s.titleAr === 'خطة خدمة المجتمع',
    );
    expect(newSlot).toBeDefined();
    expect(newSlot!.status).toBe(CHECKLIST_STATUSES.MISSING);

    // Other faculties untouched.
    const med = await facultyPage(centerToken, 'MED');
    expect(med.slots.some((s) => s.titleAr === 'خطة خدمة المجتمع')).toBe(
      false,
    );

    await waitForOutboxIdle();
    expect(
      await NotificationModel.countDocuments({
        titleAr: 'المركز عدّل بنود ملف الكلية',
        bodyAr: /خطة خدمة المجتمع/,
      }),
    ).toBe(1);
    const notification = await NotificationModel.findOne({
      titleAr: 'المركز عدّل بنود ملف الكلية',
    }).orFail();
    expect(notification.actionPath).toBe(`/faculties/${engId}`);
    expect(notification.bodyAr).toContain('خطة خدمة المجتمع');
    expect(
      await AuditLogModel.countDocuments({ action: 'CHECKLIST_ITEM_ADDED' }),
    ).toBe(1);
  });

  it('add yearly + program items to all faculties, skipping duplicates per faculty', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const yearly = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'تقارير المتابعة',
        itemType: 'yearly',
        years: ['2024', '2025', '2026'],
        scope: 'all',
      });
    expect(yearly.status).toBe(201);
    const yearlyResult = yearly.body.data as ChecklistItemEditResultDto;
    expect(yearlyResult.results).toHaveLength(3);
    expect(yearlyResult.results.every((r) => r.status === 'done')).toBe(true);
    expect(yearlyResult.results.every((r) => r.slotCount === 3)).toBe(true);

    const eng = await facultyPage(centerToken, 'ENG');
    expect(eng.counts.total).toBe(17 + 3);
    expect(
      eng.slots.filter((s) => s.groupTitleAr === 'تقارير المتابعة'),
    ).toHaveLength(3);

    // Same title again for all: every faculty skips as duplicate.
    const again = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'تقارير المتابعة',
        itemType: 'yearly',
        scope: 'all',
      });
    expect(again.status).toBe(201);
    const againResult = again.body.data as ChecklistItemEditResultDto;
    expect(againResult.results.every((r) => r.status === 'skipped')).toBe(
      true,
    );
    expect((await facultyPage(centerToken, 'ENG')).counts.total).toBe(20);

    // Program item: one slot per actual program (ENG 2, MED 1, ARTS 2).
    const program = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'ملف توصيف البرنامج',
        itemType: 'program',
        scope: 'all',
      });
    expect(program.status).toBe(201);
    const programResult = program.body.data as ChecklistItemEditResultDto;
    const slotCounts = programResult.results
      .map((r) => r.slotCount)
      .sort((a, b) => a - b);
    expect(slotCounts).toEqual([1, 2, 2]);
    const med = await facultyPage(centerToken, 'MED');
    expect(
      med.slots.filter((s) => s.groupTitleAr === 'ملف توصيف البرنامج'),
    ).toHaveLength(1);
  });

  it('remove + restore a template item preserves files, status and percentage', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const page = await facultyPage(engToken, 'ENG');
    const slot = slotByKey(page, 'student-guide');
    await upload(engToken, slot.id, 'guide');
    const approve = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({});
    expect(approve.status).toBe(200);

    const centrePage = await facultyPage(centerToken, 'ENG');
    expect(centrePage.counts).toMatchObject({
      total: 17,
      approved: 1,
      percentage: Math.round((1 / 17) * 100),
    });
    const item = centrePage.items.find((i) => i.itemKey === 'student-guide');
    expect(item).toBeDefined();

    const removed = await request(app)
      .post(`/api/checklist/items/${item!.id}/remove`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: 'faculty' });
    expect(removed.status).toBe(200);

    const afterRemove = await facultyPage(centerToken, 'ENG');
    expect(afterRemove.counts).toMatchObject({
      total: 16,
      approved: 0,
      percentage: 0,
    });
    expect(
      afterRemove.slots.some((s) => s.itemKey === 'student-guide'),
    ).toBe(false);
    const removedItem = afterRemove.items.find(
      (i) => i.itemKey === 'student-guide',
    );
    expect(removedItem!.isActive).toBe(false);
    expect(removedItem!.filedSlotCount).toBe(1);

    // A later sync must not resurrect the removed item.
    const home = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(home.status).toBe(200);
    expect((await facultyPage(centerToken, 'ENG')).counts.total).toBe(16);

    const restored = await request(app)
      .post(`/api/checklist/items/${item!.id}/restore`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: 'faculty' });
    expect(restored.status).toBe(200);

    const afterRestore = await facultyPage(centerToken, 'ENG');
    expect(afterRestore.counts).toMatchObject({
      total: 17,
      approved: 1,
      percentage: Math.round((1 / 17) * 100),
    });
    const restoredSlot = slotByKey(afterRestore, 'student-guide');
    expect(restoredSlot.id).toBe(slot.id);
    expect(restoredSlot.status).toBe(CHECKLIST_STATUSES.APPROVED);
    expect(restoredSlot.currentVersion?.versionNumber).toBe(1);
    expect(restoredSlot.versionCount).toBe(1);

    await waitForOutboxIdle();
    expect(
      await NotificationModel.countDocuments({
        titleAr: 'المركز عدّل بنود ملف الكلية',
        bodyAr: /دليل الطالب/,
      }),
    ).toBe(2);
    expect(
      await AuditLogModel.countDocuments({
        action: { $in: ['CHECKLIST_ITEM_REMOVED', 'CHECKLIST_ITEM_RESTORED'] },
        summaryAr: /دليل الطالب/,
      }),
    ).toBe(2);
  });

  it('rename one faculty vs all faculties; removed item cannot be re-added by title', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engPage = await facultyPage(centerToken, 'ENG');
    const item = engPage.items.find((i) => i.itemKey === 'training-plan')!;

    const renamedOne = await request(app)
      .patch(`/api/checklist/items/${item.id}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ titleAr: 'الخطة التدريبية للكلية', scope: 'faculty' });
    expect(renamedOne.status).toBe(200);
    expect(
      slotByKey(await facultyPage(centerToken, 'ENG'), 'training-plan')
        .titleAr,
    ).toBe('الخطة التدريبية للكلية');
    expect(
      slotByKey(await facultyPage(centerToken, 'MED'), 'training-plan')
        .titleAr,
    ).toBe('الخطة التدريبية السنوية المعتمدة');

    const renamedAll = await request(app)
      .patch(`/api/checklist/items/${item.id}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ titleAr: 'خطة التدريب المعتمدة', scope: 'all' });
    expect(renamedAll.status).toBe(200);
    const allResult = renamedAll.body.data as ChecklistItemEditResultDto;
    expect(allResult.results).toHaveLength(3);
    for (const code of ['ENG', 'MED', 'ARTS']) {
      expect(
        slotByKey(await facultyPage(centerToken, code), 'training-plan')
          .titleAr,
      ).toBe('خطة التدريب المعتمدة');
    }

    // Remove everywhere, then adding the same title skips with restore hint.
    const removedAll = await request(app)
      .post(`/api/checklist/items/${item.id}/remove`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: 'all' });
    expect(removedAll.status).toBe(200);
    const engId = await facultyId('ENG');
    const readd = await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'خطة التدريب المعتمدة',
        itemType: 'single',
        scope: 'faculty',
      });
    expect(readd.status).toBe(201);
    const readdResult = readd.body.data as ChecklistItemEditResultDto;
    expect(readdResult.results[0].status).toBe('skipped');
    expect(readdResult.results[0].messageAr).toContain('استرجعه');

    const restoredAll = await request(app)
      .post(`/api/checklist/items/${item.id}/restore`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: 'all' });
    expect(restoredAll.status).toBe(200);
    expect((await facultyPage(centerToken, 'MED')).counts.total).toBe(16);
  });

  it('percentage math after add/remove and university plan stays excluded', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');

    // Approve 2 of 17.
    const page = await facultyPage(engToken, 'ENG');
    for (const key of ['self-study', 'student-guide']) {
      const slot = slotByKey(page, key);
      await upload(engToken, slot.id, key);
      const approve = await request(app)
        .post(`/api/checklist/slots/${slot.id}/approve`)
        .set('Authorization', `Bearer ${centerToken}`)
        .send({});
      expect(approve.status).toBe(200);
    }
    expect((await facultyPage(centerToken, 'ENG')).counts.percentage).toBe(
      Math.round((2 / 17) * 100),
    );

    // Adding a yearly item (3 slots) lowers the percentage until approved.
    await request(app)
      .post(`/api/checklist/faculties/${engId}/items`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'محاضر مجلس الكلية',
        itemType: 'yearly',
        years: ['2024', '2025', '2026'],
        scope: 'faculty',
      });
    const afterAdd = await facultyPage(centerToken, 'ENG');
    expect(afterAdd.counts.total).toBe(20);
    expect(afterAdd.counts.percentage).toBe(Math.round((2 / 20) * 100));
    // University plan still present, view-only, uncounted.
    const plan = afterAdd.slots.find((s) => s.isUniversityPlan);
    expect(plan).toBeDefined();
    expect(plan!.countedInPercentage).toBe(false);
    expect(
      afterAdd.items.some((i) => i.itemKey === 'university-strategic-plan'),
    ).toBe(false);

    // Removing the approved student-guide drops approved and total.
    const item = afterAdd.items.find((i) => i.itemKey === 'student-guide')!;
    await request(app)
      .post(`/api/checklist/items/${item.id}/remove`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: 'faculty' });
    const afterRemove = await facultyPage(centerToken, 'ENG');
    expect(afterRemove.counts).toMatchObject({ total: 19, approved: 1 });
    expect(afterRemove.counts.percentage).toBe(Math.round((1 / 19) * 100));
  });

  it('item definitions materialise once and survive re-sync with centre edits intact', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engPage = await facultyPage(centerToken, 'ENG');
    expect(engPage.items).toHaveLength(12);
    expect(engPage.items.every((i) => i.isTemplate)).toBe(true);

    const item = engPage.items.find((i) => i.itemKey === 'annual-report')!;
    expect(item.itemType).toBe('yearly');
    expect(item.years).toEqual(['2024', '2025', '2026']);
    const programItem = engPage.items.find((i) => i.itemKey === 'program')!;
    expect(programItem.itemType).toBe('program');
    expect(programItem.slotCount).toBe(2);

    await request(app)
      .patch(`/api/checklist/items/${item.id}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ titleAr: 'التقارير السنوية المعتمدة', scope: 'faculty' });

    // Opening other pages / home triggers bootstrap guards, not overwrites.
    await facultyPage(centerToken, 'MED');
    const again = await facultyPage(centerToken, 'ENG');
    expect(again.items).toHaveLength(12);
    expect(
      again.items.find((i) => i.itemKey === 'annual-report')!.titleAr,
    ).toBe('التقارير السنوية المعتمدة');
    expect(
      await ChecklistItemModel.countDocuments({
        facultyId: await facultyId('ENG'),
      }),
    ).toBe(12);
  });
});
