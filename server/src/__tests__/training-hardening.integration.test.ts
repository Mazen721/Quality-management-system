import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { TrainingListDto } from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { waitForOutboxIdle } from '../modules/outbox/outbox.service.js';
import { UserModel } from '../modules/users/user.model.js';
import type {
  DirectUploadAsset,
  IStorageProvider,
  SignedDirectUpload,
  StoragePutResult,
  StorageStatResult,
} from '../providers/storage/storage.interface.js';
import {
  resetStorageProviderForTests,
  setStorageProviderForTests,
} from '../providers/storage/storage.provider.js';
import { seedInstitutionalData } from '../seeds/seed.js';

const DAY = 24 * 60 * 60 * 1000;

class FakeDirectStorage implements IStorageProvider {
  public readonly providerName = 'CLOUDINARY' as const;
  public readonly assets = new Map<string, Buffer>();
  public existsCalls = 0;

  async putBuffer(
    storageKey: string,
    data: Buffer,
  ): Promise<StoragePutResult> {
    const canonical = `cloudinary:authenticated:raw:mnu-quality/${storageKey}`;
    this.assets.set(canonical, data);
    return {
      byteSize: data.byteLength,
      sha256Checksum: createHash('sha256').update(data).digest('hex'),
      storageKey: canonical,
    };
  }

  async putStream(storageKey: string, stream: Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return this.putBuffer(storageKey, Buffer.concat(chunks));
  }

  openReadStream(storageKey: string): Readable {
    const data = this.assets.get(storageKey);
    if (!data) throw new Error('missing asset');
    return Readable.from(data);
  }

  async stat(storageKey: string): Promise<StorageStatResult> {
    return { byteSize: this.assets.get(storageKey)?.byteLength ?? 0 };
  }

  async exists(storageKey: string): Promise<boolean> {
    this.existsCalls += 1;
    return this.assets.has(storageKey);
  }

  async deleteObject(storageKey: string): Promise<void> {
    this.assets.delete(storageKey);
  }

  async createSignedDirectUpload(
    logicalStorageKey: string,
  ): Promise<SignedDirectUpload> {
    const storageKey = `cloudinary:authenticated:raw:mnu-quality/${logicalStorageKey}`;
    return {
      uploadUrl: 'https://api.cloudinary.com/v1_1/fake/raw/upload',
      storageKey,
      fields: { public_id: logicalStorageKey, signature: 'signed' },
      expiresAt: new Date(Date.now() + 3600_000),
    };
  }

  async verifyDirectUpload(storageKey: string): Promise<DirectUploadAsset> {
    const data = this.assets.get(storageKey);
    if (!data) throw new Error('missing asset');
    return {
      storageKey,
      byteSize: data.byteLength,
      format: storageKey.split('.').pop() ?? '',
      resourceType: 'raw',
    };
  }

  async createSignedDownloadUrl(storageKey: string) {
    return {
      url: `https://res.cloudinary.com/fake/signed/${encodeURIComponent(storageKey)}`,
      expiresAt: new Date(Date.now() + 3600_000),
    };
  }
}

describe('training hardening: pagination, averages, URLs, upload auth', () => {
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

  function courseBody(overrides: Record<string, unknown> = {}) {
    return {
      titleAr: 'دورة تجريبية للاختبار',
      descriptionAr: 'تفاصيل الدورة',
      lecturerNameAr: 'د. محاضر تجريبي',
      placeAr: 'قاعة التدريب',
      startsAt: new Date(Date.now() + 7 * DAY).toISOString(),
      audience: 'ALL',
      scope: 'UNIVERSITY',
      targetFacultyIds: [],
      status: 'PUBLISHED',
      ...overrides,
    };
  }

  async function createCourse(
    token: string,
    overrides: Record<string, unknown> = {},
  ) {
    return request(app)
      .post('/api/training/courses')
      .set('Authorization', `Bearer ${token}`)
      .send(courseBody(overrides));
  }

  async function listRaw(token: string, query: string) {
    return request(app)
      .get(`/api/training/courses${query}`)
      .set('Authorization', `Bearer ${token}`);
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'qms-training-hardening-'),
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

  afterEach(() => {
    resetStorageProviderForTests();
  });

  it('rejects unsafe training URLs (javascript:, data:, http:, credentials)', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');

    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'http://example.com/form',
      'https://user:pass@example.com/form',
    ]) {
      const res = await createCourse(centre, { externalFormUrl: bad });
      expect(res.status, bad).toBe(400);
    }

    const badExtra = await createCourse(centre, {
      extraLinkUrl: 'javascript:alert(2)',
    });
    expect(badExtra.status).toBe(400);

    const ok = await createCourse(centre, {
      titleAr: 'دورة بروابط صالحة',
      externalFormUrl: 'https://forms.example.com/eval',
      extraLinkUrl: 'https://example.com/extra',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.data.externalFormUrl).toBe(
      'https://forms.example.com/eval',
    );

    const badPatch = await request(app)
      .patch(`/api/training/courses/${ok.body.data.id}`)
      .set('Authorization', `Bearer ${centre}`)
      .send(courseBody({ titleAr: 'دورة بروابط صالحة', extraLinkUrl: 'http://bad.example.com' }));
    expect(badPatch.status).toBe(400);
  });

  it('rejects unauthorized uploads before multer parses the multipart body', async () => {
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewer = await demoSignIn('reviewer1@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const created = await createCourse(eng, {
      titleAr: 'دورة بمرفقات محمية',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
    });
    expect(created.status).toBe(201);
    const courseId = created.body.data.id as string;

    const otherFacultyUpload = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${med}`)
      .set('Content-Type', 'multipart/form-data; boundary=broken')
      .send('--broken\r\nnot-valid-multipart');
    expect(otherFacultyUpload.status).toBe(403);

    const reviewerUpload = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${reviewer}`)
      .set('Content-Type', 'multipart/form-data; boundary=broken')
      .send('--broken\r\nnot-valid-multipart');
    expect(reviewerUpload.status).toBe(403);

    const medIntent = await request(app)
      .post(`/api/training/courses/${courseId}/attachments/direct-upload-intent`)
      .set('Authorization', `Bearer ${med}`)
      .send({ kind: 'REPORT', originalFilename: 'x.pdf', byteSize: 100 });
    expect(medIntent.status).toBe(403);

    const reviewerIntent = await request(app)
      .post(`/api/training/courses/${courseId}/attachments/direct-upload-intent`)
      .set('Authorization', `Bearer ${reviewer}`)
      .send({ kind: 'REPORT', originalFilename: 'x.pdf', byteSize: 100 });
    expect(reviewerIntent.status).toBe(403);

    const medComplete = await request(app)
      .post(
        `/api/training/courses/${courseId}/attachments/direct-upload-complete`,
      )
      .set('Authorization', `Bearer ${med}`)
      .send({
        kind: 'REPORT',
        storageKey: 'training/x/direct-y.pdf',
        originalFilename: 'x.pdf',
        byteSize: 100,
      });
    expect(medComplete.status).toBe(403);
  });

  it('paginates, filters, sorts and aggregates evaluation count/average correctly', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const deputy = await demoSignIn('center.deputy@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const now = Date.now();
    const cUpcoming1 = await createCourse(centre, {
      titleAr: 'قادمة قريبة',
      startsAt: new Date(now + 2 * DAY).toISOString(),
    });
    const cUpcoming2 = await createCourse(centre, {
      titleAr: 'قادمة بعيدة',
      startsAt: new Date(now + 5 * DAY).toISOString(),
    });
    const cPast1 = await createCourse(centre, {
      titleAr: 'منتهية قريبة',
      startsAt: new Date(now - 2 * DAY).toISOString(),
    });
    const cPast2 = await createCourse(centre, {
      titleAr: 'منتهية قديمة',
      startsAt: new Date(now - 5 * DAY).toISOString(),
    });
    const cDraft = await createCourse(centre, {
      titleAr: 'مسودة قريب',
      startsAt: new Date(now + 1 * DAY).toISOString(),
      status: 'DRAFT',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
    });
    for (const res of [cUpcoming1, cUpcoming2, cPast1, cPast2, cDraft]) {
      expect(res.status).toBe(201);
    }

    const page1 = await listRaw(centre, '?filter=ALL&page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.data.courses.map((c: { titleAr: string }) => c.titleAr)).toEqual([
      'قادمة قريبة',
      'قادمة بعيدة',
    ]);
    expect(page1.body.meta).toEqual({
      page: 1,
      limit: 2,
      total: 5,
      totalPages: 3,
    });

    const page2 = await listRaw(centre, '?filter=ALL&page=2&limit=2');
    expect(page2.body.data.courses.map((c: { titleAr: string }) => c.titleAr)).toEqual([
      'منتهية قريبة',
      'منتهية قديمة',
    ]);
    const page3 = await listRaw(centre, '?filter=ALL&page=3&limit=2');
    expect(page3.body.data.courses).toHaveLength(1);
    expect(page3.body.data.courses[0].titleAr).toBe('مسودة قريب');
    const page4 = await listRaw(centre, '?filter=ALL&page=4&limit=2');
    expect(page4.body.data.courses).toHaveLength(0);
    expect(page4.body.meta.total).toBe(5);

    const upcoming = await listRaw(centre, '?filter=UPCOMING&limit=10');
    expect(upcoming.body.data.courses.map((c: { titleAr: string }) => c.titleAr)).toEqual([
      'قادمة قريبة',
      'قادمة بعيدة',
    ]);
    const past = await listRaw(centre, '?filter=PAST&limit=10');
    expect(past.body.data.courses.map((c: { titleAr: string }) => c.titleAr)).toEqual([
      'منتهية قريبة',
      'منتهية قديمة',
    ]);
    const myDrafts = await listRaw(centre, '?filter=MY_DRAFTS');
    expect(myDrafts.body.data.courses.map((c: { titleAr: string }) => c.titleAr)).toEqual([
      'مسودة قريب',
    ]);

    // No evaluations yet: count 0, average null (not 0).
    const beforeEval = await listRaw(centre, '?filter=PAST&limit=10');
    const beforeItem = (beforeEval.body.data as TrainingListDto).courses.find(
      (c) => c.titleAr === 'منتهية قريبة',
    )!;
    expect(beforeItem.evaluatorsCount).toBe(0);
    expect(beforeItem.overallAverage).toBeNull();

    const pastCourseId = cPast1.body.data.id as string;
    const ratings = {
      lecturerRating: 4,
      contentRating: 4,
      organizationRating: 5,
      benefitRating: 5,
    };
    for (const [token, overallRating] of [
      [deputy, 5],
      [eng, 4],
      [med, 4],
    ] as const) {
      const evalRes = await request(app)
        .post(`/api/training/courses/${pastCourseId}/evaluations`)
        .set('Authorization', `Bearer ${token}`)
        .send({ ...ratings, overallRating });
      expect(evalRes.status).toBe(201);
    }

    const afterEval = await listRaw(centre, '?filter=PAST&limit=10');
    const afterItem = (afterEval.body.data as TrainingListDto).courses.find(
      (c) => c.id === pastCourseId,
    )!;
    expect(afterItem.evaluatorsCount).toBe(3);
    expect(afterItem.overallAverage).toBe(4.3);
  });

  it('notifies newly targeted faculty managers when a published course expands', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const engId = await facultyId('ENG');
    const medId = await facultyId('MED');

    const engManager = await UserModel.findOne({
      email: 'eng.quality@mnu.edu.eg',
    }).orFail();
    const medManager = await UserModel.findOne({
      email: 'med.quality@mnu.edu.eg',
    }).orFail();

    const created = await createCourse(centre, {
      titleAr: 'دورة توسيع النطاق',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
    });
    expect(created.status).toBe(201);
    const courseId = created.body.data.id as string;

    await waitForOutboxIdle();
    const engBefore = await NotificationModel.countDocuments({
      type: 'TRAINING_COURSE_PUBLISHED',
      recipientUserId: engManager._id,
    });
    const medBefore = await NotificationModel.countDocuments({
      type: 'TRAINING_COURSE_PUBLISHED',
      recipientUserId: medManager._id,
    });
    expect(engBefore).toBe(1);
    expect(medBefore).toBe(0);

    const expanded = await request(app)
      .patch(`/api/training/courses/${courseId}`)
      .set('Authorization', `Bearer ${centre}`)
      .send(
        courseBody({
          titleAr: 'دورة توسيع النطاق',
          scope: 'FACULTIES',
          targetFacultyIds: [engId, medId],
        }),
      );
    expect(expanded.status).toBe(200);
    await waitForOutboxIdle();

    expect(
      await NotificationModel.countDocuments({
        type: 'TRAINING_COURSE_PUBLISHED',
        recipientUserId: engManager._id,
      }),
    ).toBe(1);
    expect(
      await NotificationModel.countDocuments({
        type: 'TRAINING_COURSE_PUBLISHED',
        recipientUserId: medManager._id,
      }),
    ).toBe(1);
  });

  it('direct upload streams from disk, skips exists() for signing/download redirect, and refuses replay', async () => {
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');
    const created = await createCourse(eng, {
      titleAr: 'دورة رفع مباشر للتدريب',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
    });
    expect(created.status).toBe(201);
    const courseId = created.body.data.id as string;

    const storage = new FakeDirectStorage();
    setStorageProviderForTests(storage);
    const file = Buffer.from(
      '%PDF-1.4\n%QMS-training-direct\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
      'utf8',
    );

    const intent = await request(app)
      .post(
        `/api/training/courses/${courseId}/attachments/direct-upload-intent`,
      )
      .set('Authorization', `Bearer ${eng}`)
      .send({
        kind: 'REPORT',
        originalFilename: 'تقرير-الدورة.pdf',
        byteSize: file.byteLength,
      });
    expect(intent.status).toBe(201);
    const storageKey = intent.body.data.storageKey as string;
    storage.assets.set(storageKey, file);

    const complete = await request(app)
      .post(
        `/api/training/courses/${courseId}/attachments/direct-upload-complete`,
      )
      .set('Authorization', `Bearer ${eng}`)
      .send({
        kind: 'REPORT',
        storageKey,
        originalFilename: 'تقرير-الدورة.pdf',
        byteSize: file.byteLength,
      });
    expect(complete.status).toBe(201);
    expect(complete.body.data.attachments).toHaveLength(1);
    expect(storage.existsCalls).toBe(0);

    const replay = await request(app)
      .post(
        `/api/training/courses/${courseId}/attachments/direct-upload-complete`,
      )
      .set('Authorization', `Bearer ${eng}`)
      .send({
        kind: 'REPORT',
        storageKey,
        originalFilename: 'تقرير-الدورة.pdf',
        byteSize: file.byteLength,
      });
    expect(replay.status).toBe(409);

    const attachmentId = complete.body.data.attachments[0].id as string;
    const fileUrl = await request(app)
      .get(
        `/api/training/courses/${courseId}/attachments/${attachmentId}/file-url`,
      )
      .set('Authorization', `Bearer ${eng}`);
    expect(fileUrl.status).toBe(200);
    expect(fileUrl.body.data.url).toContain('res.cloudinary.com');

    const download = await request(app)
      .get(
        `/api/training/courses/${courseId}/attachments/${attachmentId}/file`,
      )
      .set('Authorization', `Bearer ${eng}`)
      .redirects(0);
    expect(download.status).toBe(302);
    expect(download.headers.location).toContain('res.cloudinary.com');
    expect(storage.existsCalls).toBe(0);
  });
});
