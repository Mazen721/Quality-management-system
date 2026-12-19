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
  API_ERROR_CODES,
  CHECKLIST_STATUSES,
  type ChecklistFacultyPageDto,
  type ChecklistHomeDto,
  type ChecklistSlotDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { ChecklistSlotModel } from '../modules/checklist/checklist-slot.model.js';
import {
  computeChecklistCounts,
  ensureAllChecklistSlots,
} from '../modules/checklist/checklist.service.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { waitForOutboxIdle } from '../modules/outbox/outbox.service.js';
import { seedChecklistDemoData, seedInstitutionalData } from '../seeds/seed.js';

function pdfBuffer(tag = 'v1'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

function mp4Buffer(): Buffer {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  return buf;
}

describe('002 checklist: sync, percentages, permissions, in-item review', () => {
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

  async function facultyPage(
    token: string,
    code: string,
  ): Promise<ChecklistFacultyPageDto> {
    const faculty = await FacultyModel.findOne({ code }).orFail();
    const res = await request(app)
      .get(`/api/checklist/faculties/${faculty._id.toHexString()}`)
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

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'qms-checklist-storage-'),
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

  it('syncs slots idempotently: 13 items expanded, no duplicates, files/statuses preserved', async () => {
    await ensureAllChecklistSlots();
    const firstCount = await ChecklistSlotModel.countDocuments();
    // ENG: 9 single + 3 reports + 3 videos + 2 programs = 17
    // MED: 9 + 3 + 3 + 1 = 16 · ARTS: 9 + 3 + 3 + 2 = 17 · plan = 1
    expect(firstCount).toBe(17 + 16 + 17 + 1);

    // Mark one slot approved with a file marker, re-sync twice.
    const slot = await ChecklistSlotModel.findOne({
      itemKey: 'faculty-strategic-plan',
    }).orFail();
    slot.status = CHECKLIST_STATUSES.APPROVED;
    await slot.save();

    await ensureAllChecklistSlots();
    await ensureAllChecklistSlots();
    expect(await ChecklistSlotModel.countDocuments()).toBe(firstCount);
    const after = await ChecklistSlotModel.findById(slot._id).orFail();
    expect(after.status).toBe(CHECKLIST_STATUSES.APPROVED);
  });

  it('percentage math counts approved over counted slots only', () => {
    const counts = computeChecklistCounts([
      { status: 'APPROVED', countedInPercentage: true },
      { status: 'APPROVED', countedInPercentage: true },
      { status: 'WAITING_REVIEW', countedInPercentage: true },
      { status: 'NEEDS_MODIFICATION', countedInPercentage: true },
      { status: 'MISSING', countedInPercentage: true },
      { status: 'APPROVED', countedInPercentage: false },
    ]);
    expect(counts).toEqual({
      total: 5,
      approved: 2,
      uploaded: 4,
      waitingReview: 1,
      needsModification: 1,
      missing: 1,
      percentage: 40,
    });
    expect(computeChecklistCounts([]).percentage).toBe(0);
  });

  it('centre home lists faculties with percentages; faculty manager is refused the list', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const home = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(home.status).toBe(200);
    const data = home.body.data as ChecklistHomeDto;
    expect(data.faculties).toHaveLength(3);
    expect(data.university.total).toBe(17 + 16 + 17);
    expect(data.university.percentage).toBe(0);

    const refused = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${engToken}`);
    expect(refused.status).toBe(403);
  });

  it('full flow: upload → waiting → modification with note → re-upload → approve, with notifications', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const page = await facultyPage(engToken, 'ENG');
    expect(page.permissions).toEqual({
      canUpload: true,
      canReview: false,
      canUploadUniversityPlan: false,
      canEditItems: false,
    });
    const slot = slotByKey(page, 'self-study');
    expect(slot.status).toBe(CHECKLIST_STATUSES.MISSING);

    const upload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', pdfBuffer('v1'), 'الدراسة-الذاتية.pdf');
    expect(upload.status).toBe(201);
    expect(upload.body.data.status).toBe(CHECKLIST_STATUSES.WAITING_REVIEW);
    expect(upload.body.data.currentVersion.versionNumber).toBe(1);

    // Centre notified about the upload (via outbox background drain).
    await waitForOutboxIdle();
    expect(
      await NotificationModel.countDocuments({
        titleAr: 'ملف جديد مستني المراجعة',
      }),
    ).toBeGreaterThan(0);

    // Modification requires a note.
    const noNote = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ noteAr: '' });
    expect(noNote.status).toBe(400);

    const modify = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ noteAr: 'حدّثوا أعداد الطلاب لآخر عام جامعي' });
    expect(modify.status).toBe(200);
    expect(modify.body.data.status).toBe(
      CHECKLIST_STATUSES.NEEDS_MODIFICATION,
    );
    expect(modify.body.data.reviewNoteAr).toContain('أعداد الطلاب');

    // Faculty sees the note on the item; approving now is a conflict.
    const pageAfterModify = await facultyPage(engToken, 'ENG');
    expect(slotByKey(pageAfterModify, 'self-study').reviewNoteAr).toContain(
      'أعداد الطلاب',
    );
    const earlyApprove = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({});
    expect(earlyApprove.status).toBe(409);

    // Re-upload returns to waiting with version 2; old version kept.
    const reupload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', pdfBuffer('v2'), 'الدراسة-الذاتية-معدلة.pdf');
    expect(reupload.status).toBe(201);
    expect(reupload.body.data.status).toBe(CHECKLIST_STATUSES.WAITING_REVIEW);
    expect(reupload.body.data.currentVersion.versionNumber).toBe(2);

    const versions = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(versions.status).toBe(200);
    expect(versions.body.data).toHaveLength(2);

    const approve = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({});
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe(CHECKLIST_STATUSES.APPROVED);

    const finalPage = await facultyPage(centerToken, 'ENG');
    expect(finalPage.counts.approved).toBe(1);
    expect(finalPage.counts.uploaded).toBe(1);
    expect(finalPage.counts.percentage).toBe(Math.round((1 / 17) * 100));

    // Faculty notified on modification request and approval.
    await waitForOutboxIdle();
    expect(
      await NotificationModel.countDocuments({
        titleAr: 'المركز طلب تعديل بند في ملف الكلية',
      }),
    ).toBe(1);
    expect(
      await NotificationModel.countDocuments({
        titleAr: 'تم اعتماد بند في ملف الكلية',
      }),
    ).toBe(1);

    // Download current file works for the faculty.
    const download = await request(app)
      .get(`/api/checklist/slots/${slot.id}/file`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');
  });

  it('permission matrix: faculty cannot see/approve/upload for others; centre cannot upload faculty slots; reviewer read-only', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const adminToken = await demoSignIn('admin@mnu.edu.eg');

    const eng = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const medPageAsEng = await request(app)
      .get(
        `/api/checklist/faculties/${(await FacultyModel.findOne({ code: 'MED' }).orFail())._id.toHexString()}`,
      )
      .set('Authorization', `Bearer ${engToken}`);
    expect(medPageAsEng.status).toBe(403);
    expect(medPageAsEng.body.error.code).toBe(API_ERROR_CODES.FORBIDDEN_SCOPE);

    const engPage = await facultyPage(centerToken, 'ENG');
    const slot = slotByKey(engPage, 'student-guide');

    // Other faculty cannot upload into ENG.
    const medUpload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${medToken}`)
      .attach('file', pdfBuffer(), 'دليل.pdf');
    expect(medUpload.status).toBe(403);

    // Centre cannot upload a faculty slot.
    const centreUpload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${centerToken}`)
      .attach('file', pdfBuffer(), 'دليل.pdf');
    expect(centreUpload.status).toBe(403);

    // Faculty cannot approve its own slot.
    await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', pdfBuffer(), 'دليل-الطالب.pdf');
    const facultyApprove = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({});
    expect(facultyApprove.status).toBe(403);

    // Reviewer: read-only home + faculty page, no approve/upload.
    const reviewerHome = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(reviewerHome.status).toBe(200);
    const reviewerPage = await facultyPage(reviewerToken, 'ENG');
    expect(reviewerPage.permissions).toEqual({
      canUpload: false,
      canReview: false,
      canUploadUniversityPlan: false,
      canEditItems: false,
    });
    const reviewerApprove = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({});
    expect(reviewerApprove.status).toBe(403);

    // System admin: setup only, no checklist access.
    const adminHome = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminHome.status).toBe(403);
    expect(eng).toBeDefined();
  });

  it('university plan: centre uploads once, shows in every faculty, excluded from percentage', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const engPage = await facultyPage(centerToken, 'ENG');
    const plan = slotByKey(engPage, 'university-strategic-plan');
    expect(plan.isUniversityPlan).toBe(true);
    expect(plan.countedInPercentage).toBe(false);
    expect(plan.currentVersion).toBeNull();
    expect(engPage.counts.total).toBe(17);

    // Faculty cannot upload the plan.
    const facultyUpload = await request(app)
      .post(`/api/checklist/slots/${plan.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', pdfBuffer(), 'خطة.pdf');
    expect(facultyUpload.status).toBe(403);

    const centreUpload = await request(app)
      .post(`/api/checklist/slots/${plan.id}/upload`)
      .set('Authorization', `Bearer ${centerToken}`)
      .attach('file', pdfBuffer('plan'), 'الخطة-الاستراتيجية-للجامعة.pdf');
    expect(centreUpload.status).toBe(201);

    // Same file visible from another faculty; percentages unchanged.
    const medPage = await facultyPage(centerToken, 'MED');
    const medPlan = slotByKey(medPage, 'university-strategic-plan');
    expect(medPlan.id).toBe(plan.id);
    expect(medPlan.currentVersion?.originalFilename).toContain(
      'الخطة-الاستراتيجية-للجامعة',
    );
    expect(medPage.counts.total).toBe(16);
    expect(medPage.counts.approved).toBe(0);

    // Plan cannot be approved / modification-requested.
    const approvePlan = await request(app)
      .post(`/api/checklist/slots/${plan.id}/approve`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({});
    expect(approvePlan.status).toBe(409);
  });

  it('file validation: video slot requires MP4, document slot rejects fake files, Arabic errors', async () => {
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const page = await facultyPage(engToken, 'ENG');
    const videoSlot = slotByKey(page, 'evacuation-video', '2025 / 2026');
    const docSlot = slotByKey(page, 'training-plan');

    const pdfInVideo = await request(app)
      .post(`/api/checklist/slots/${videoSlot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', pdfBuffer(), 'فيديو.pdf');
    expect(pdfInVideo.status).toBe(400);
    expect(pdfInVideo.body.error.messageAr).toContain('MP4');

    const mp4InVideo = await request(app)
      .post(`/api/checklist/slots/${videoSlot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', mp4Buffer(), 'فيديو-الإخلاء.mp4');
    expect(mp4InVideo.status).toBe(201);
    expect(mp4InVideo.body.data.currentVersion.fileFormat).toBe('MP4');

    const fakeDoc = await request(app)
      .post(`/api/checklist/slots/${docSlot.id}/upload`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', Buffer.from('not a real document'), 'خطة.pdf');
    expect(fakeDoc.status).toBe(400);
    expect(fakeDoc.body.error.messageAr).toMatch(/[\u0600-\u06FF]/);
  });

  it('new program created by system admin gets its slot immediately; deactivation hides it', async () => {
    const adminToken = await demoSignIn('admin@mnu.edu.eg');
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await FacultyModel.findOne({ code: 'ENG' }).orFail();

    const before = await facultyPage(centerToken, 'ENG');
    expect(before.counts.total).toBe(17);

    const created = await request(app)
      .post('/api/programs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        facultyId: eng._id.toHexString(),
        nameAr: 'برنامج هندسة الميكاترونكس',
        code: 'ENG-MECHATRONICS',
        degreeTypeAr: 'بكالوريوس',
      });
    expect(created.status).toBe(201);

    const after = await facultyPage(centerToken, 'ENG');
    expect(after.counts.total).toBe(18);
    expect(
      after.slots.some((s) => s.titleAr === 'برنامج هندسة الميكاترونكس'),
    ).toBe(true);

    const deactivated = await request(app)
      .patch(`/api/programs/${created.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const afterDeactivate = await facultyPage(centerToken, 'ENG');
    expect(afterDeactivate.counts.total).toBe(17);
  });

  it('demo seed fills the new shape lightly with varied statuses (Arts 8/18 approved)', async () => {
    await seedChecklistDemoData();
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');

    const home = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(home.status).toBe(200);
    const data = home.body.data as ChecklistHomeDto;
    expect(data.faculties).toHaveLength(8);
    expect(data.university.percentage).toBeGreaterThan(35);
    expect(data.university.percentage).toBeLessThan(70);

    const arts = await facultyPage(centerToken, 'ARTS');
    expect(arts.counts).toMatchObject({
      total: 18,
      approved: 8,
      uploaded: 12,
      waitingReview: 3,
      needsModification: 1,
      missing: 6,
      percentage: 44,
    });
    const plan = slotByKey(arts, 'university-strategic-plan');
    expect(plan.currentVersion).not.toBeNull();

    // Re-running the demo seed does not duplicate or reset anything.
    const slotsBefore = await ChecklistSlotModel.countDocuments();
    await seedChecklistDemoData();
    expect(await ChecklistSlotModel.countDocuments()).toBe(slotsBefore);
    const artsAgain = await facultyPage(centerToken, 'ARTS');
    expect(artsAgain.counts.approved).toBe(8);
  }, 15_000);
});
