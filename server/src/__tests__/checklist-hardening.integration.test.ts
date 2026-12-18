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
  type ChecklistSlotDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { ChecklistFileVersionModel } from '../modules/checklist/checklist-file-version.model.js';
import { ChecklistSlotModel } from '../modules/checklist/checklist-slot.model.js';
import { ChecklistSyncStateModel } from '../modules/checklist/checklist-sync-state.model.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function pdfBuffer(tag = 'v1'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

describe('checklist hardening: races, history, deactivation, delete order', () => {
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
      path.join(os.tmpdir(), 'qms-checklist-hardening-'),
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

  it('re-upload after APPROVED returns to WAITING_REVIEW and clears stale review note/approval', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const slot = slotByKey(await facultyPage(eng, 'ENG'), 'self-study');

    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', pdfBuffer('v1'), 'study.pdf')
      ).status,
    ).toBe(201);

    const modify = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centre}`)
      .send({ noteAr: 'ملاحظة قديمة يجب ألا تبقى' });
    expect(modify.status).toBe(200);

    const v2 = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${eng}`)
      .attach('file', pdfBuffer('v2-longer'), 'study-v2.pdf');
    expect(v2.status).toBe(201);
    expect(v2.body.data.status).toBe(CHECKLIST_STATUSES.WAITING_REVIEW);
    expect(v2.body.data.reviewNoteAr).toBeNull();

    const approved = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centre}`)
      .send({});
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe(CHECKLIST_STATUSES.APPROVED);

    const slotAfterApproval = await ChecklistSlotModel.findById(slot.id).orFail();
    expect(slotAfterApproval.approvedVersionId?.equals(slotAfterApproval.currentVersionId!)).toBe(true);
    const approvedVersionId = slotAfterApproval.currentVersionId!;

    const v3 = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${eng}`)
      .attach('file', pdfBuffer('v3'), 'study-v3.pdf');
    expect(v3.status).toBe(201);
    expect(v3.body.data.status).toBe(CHECKLIST_STATUSES.WAITING_REVIEW);
    expect(v3.body.data.currentVersion.versionNumber).toBe(3);
    expect(v3.body.data.reviewNoteAr).toBeNull();

    const after = await ChecklistSlotModel.findById(slot.id).orFail();
    expect(after.approvedVersionId).toBeNull();
    expect(after.reviewNoteAr).toBeNull();
    expect(after.reviewNoteAt).toBeNull();
    expect(after.reviewNoteById).toBeNull();
    expect(after.currentVersionId?.equals(approvedVersionId)).toBe(false);
  });

  it('stale approve/request-modification with an old expectedVersionId returns 409', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const slot = slotByKey(await facultyPage(eng, 'ENG'), 'self-study');

    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', pdfBuffer('v1'), 'study.pdf')
      ).status,
    ).toBe(201);
    const slotAfterV1 = await ChecklistSlotModel.findById(slot.id).orFail();
    const v1Id = slotAfterV1.currentVersionId!.toHexString();

    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', pdfBuffer('v2'), 'study-v2.pdf')
      ).status,
    ).toBe(201);
    const slotAfterV2 = await ChecklistSlotModel.findById(slot.id).orFail();
    const v2Id = slotAfterV2.currentVersionId!.toHexString();

    const staleApprove = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centre}`)
      .send({ expectedVersionId: v1Id });
    expect(staleApprove.status).toBe(409);

    const staleModify = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centre}`)
      .send({ noteAr: 'ملاحظة على نسخة قديمة', expectedVersionId: v1Id });
    expect(staleModify.status).toBe(409);

    const currentApprove = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centre}`)
      .send({ expectedVersionId: v2Id });
    expect(currentApprove.status).toBe(200);
    expect(currentApprove.body.data.status).toBe(CHECKLIST_STATUSES.APPROVED);
  });

  it('serves historical version file/file-url with the same authorization as current access', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const slot = slotByKey(await facultyPage(eng, 'ENG'), 'self-study');
    const v1Bytes = pdfBuffer('v1');
    const v2Bytes = pdfBuffer('v2-with-more-bytes-for-length');

    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', v1Bytes, 'study-v1.pdf')
      ).status,
    ).toBe(201);
    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', v2Bytes, 'study-v2.pdf')
      ).status,
    ).toBe(201);

    const v1Download = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/1/file`)
      .set('Authorization', `Bearer ${eng}`);
    expect(v1Download.status).toBe(200);
    expect(v1Download.headers['content-type']).toContain('application/pdf');
    expect(v1Download.headers['content-length']).toBe(
      String(v1Bytes.byteLength),
    );

    const v1Url = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/1/file-url`)
      .set('Authorization', `Bearer ${centre}`);
    expect(v1Url.status).toBe(200);
    expect(v1Url.body.data).toEqual({ url: null, expiresAt: null });

    const otherFaculty = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/1/file`)
      .set('Authorization', `Bearer ${med}`);
    expect(otherFaculty.status).toBe(403);
    const otherFacultyUrl = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/1/file-url`)
      .set('Authorization', `Bearer ${med}`);
    expect(otherFacultyUrl.status).toBe(403);

    const missing = await request(app)
      .get(`/api/checklist/slots/${slot.id}/versions/99/file`)
      .set('Authorization', `Bearer ${eng}`);
    expect(missing.status).toBe(404);

    const version = await ChecklistFileVersionModel.findOne({
      slotId: slot.id,
      versionNumber: 1,
    }).orFail();
    version.originalFilename = 'tampered.pdf';
    await expect(version.save()).rejects.toThrow(
      /لا يمكن تعديل أو حذف إصدارات/,
    );
  });

  it('rejects checklist mutations for a deactivated faculty while keeping read access', async () => {
    const admin = await demoSignIn('admin@mnu.edu.eg');
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const slot = slotByKey(await facultyPage(eng, 'ENG'), 'self-study');

    expect(
      (
        await request(app)
          .post(`/api/checklist/slots/${slot.id}/upload`)
          .set('Authorization', `Bearer ${eng}`)
          .attach('file', pdfBuffer('v1'), 'study.pdf')
      ).status,
    ).toBe(201);

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const deactivated = await request(app)
      .patch(`/api/faculties/${engFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${admin}`)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const upload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${eng}`)
      .attach('file', pdfBuffer('v2'), 'study-v2.pdf');
    expect(upload.status).toBe(409);

    const intent = await request(app)
      .post(`/api/checklist/slots/${slot.id}/direct-upload-intent`)
      .set('Authorization', `Bearer ${eng}`)
      .send({ originalFilename: 'study.pdf', byteSize: 100 });
    expect(intent.status).toBe(409);

    const approve = await request(app)
      .post(`/api/checklist/slots/${slot.id}/approve`)
      .set('Authorization', `Bearer ${centre}`)
      .send({});
    expect(approve.status).toBe(409);

    const modify = await request(app)
      .post(`/api/checklist/slots/${slot.id}/request-modification`)
      .set('Authorization', `Bearer ${centre}`)
      .send({ noteAr: 'لا يجب أن يتم الطلب' });
    expect(modify.status).toBe(409);

    // Read access still works for the centre on deactivated faculty history.
    const readPage = await request(app)
      .get(`/api/checklist/faculties/${engFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${centre}`);
    expect(readPage.status).toBe(200);
  });

  it('rejects unauthorized/malformed uploads before multer parses the body', async () => {
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewer = await demoSignIn('reviewer1@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const slot = slotByKey(await facultyPage(eng, 'ENG'), 'self-study');

    const otherFaculty = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${med}`)
      .set('Content-Type', 'multipart/form-data; boundary=broken')
      .send('--broken\r\nnot-valid-multipart');
    expect(otherFaculty.status).toBe(403);

    const reviewerUpload = await request(app)
      .post(`/api/checklist/slots/${slot.id}/upload`)
      .set('Authorization', `Bearer ${reviewer}`)
      .set('Content-Type', 'multipart/form-data; boundary=broken')
      .send('--broken\r\nnot-valid-multipart');
    expect(reviewerUpload.status).toBe(403);
  });

  it('blocked faculty delete leaves empty checklist slots untouched (no partial mutation)', async () => {
    const admin = await demoSignIn('admin@mnu.edu.eg');
    const created = await request(app)
      .post('/api/faculties')
      .set('Authorization', `Bearer ${admin}`)
      .send({ nameAr: 'كلية الحذف المحجوب', code: 'BLOCK-DEL' });
    expect(created.status).toBe(201);
    const facultyId = created.body.data.id as string;

    const program = await request(app)
      .post('/api/programs')
      .set('Authorization', `Bearer ${admin}`)
      .send({
        facultyId,
        nameAr: 'برنامج حاجب للحذف',
        code: 'BLOCK-DEL-PROG',
        degreeTypeAr: 'بكالوريوس',
      });
    expect(program.status).toBe(201);

    const slotsBefore = await ChecklistSlotModel.countDocuments({ facultyId });
    expect(slotsBefore).toBeGreaterThan(0);

    const blockedDelete = await request(app)
      .delete(`/api/faculties/${facultyId}`)
      .set('Authorization', `Bearer ${admin}`);
    expect(blockedDelete.status).toBe(409);

    expect(await FacultyModel.findById(facultyId)).not.toBeNull();
    expect(await ProgramModel.countDocuments({ facultyId })).toBe(1);
    expect(await ChecklistSlotModel.countDocuments({ facultyId })).toBe(
      slotsBefore,
    );
  });

  it('steady-state checklist reads do not write slots or sync state', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    // First read performs the one-time bootstrap and records the sync version.
    await facultyPage(centre, 'ENG');
    const syncBefore = await ChecklistSyncStateModel.findById('slots').orFail();
    const slotsBefore = await ChecklistSlotModel.find({})
      .select('_id updatedAt status')
      .sort({ _id: 1 })
      .lean();

    const home = await request(app)
      .get('/api/checklist/faculties')
      .set('Authorization', `Bearer ${centre}`);
    expect(home.status).toBe(200);
    const page = await facultyPage(centre, 'ENG');
    expect(page.slots.length).toBeGreaterThan(0);

    const syncAfter = await ChecklistSyncStateModel.findById('slots').orFail();
    expect(syncAfter.updatedAt.getTime()).toBe(syncBefore.updatedAt.getTime());
    const slotsAfter = await ChecklistSlotModel.find({})
      .select('_id updatedAt status')
      .sort({ _id: 1 })
      .lean();
    expect(
      slotsAfter.map((s) => [s._id.toHexString(), s.updatedAt.getTime()]),
    ).toEqual(
      slotsBefore.map((s) => [s._id.toHexString(), s.updatedAt.getTime()]),
    );
  });
});
