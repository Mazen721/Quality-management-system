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
import type { TrainingCourseDto, TrainingListDto } from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { waitForOutboxIdle } from '../modules/outbox/outbox.service.js';
import { seedInstitutionalData, seedTrainingDemoData } from '../seeds/seed.js';

const DAY = 24 * 60 * 60 * 1000;

function pdfBuffer(tag = 'report'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

function pngBuffer(): Buffer {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
}

describe('003 training: scope, visibility, draft/publish, evaluation, attachments', () => {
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

  async function listCourses(
    token: string,
    filter = 'ALL',
  ): Promise<TrainingListDto> {
    const res = await request(app)
      .get(`/api/training/courses?filter=${filter}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.data as TrainingListDto;
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'qms-training-storage-'),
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

  it('centre creates university + multi-faculty courses; faculty sees own scope + university only', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');
    const medId = await facultyId('MED');

    const uni = await createCourse(centre, { titleAr: 'دورة الجامعة كلها' });
    expect(uni.status).toBe(201);
    const multi = await createCourse(centre, {
      titleAr: 'دورة طب وهندسة',
      scope: 'FACULTIES',
      targetFacultyIds: [engId, medId],
    });
    expect(multi.status).toBe(201);
    const medOnly = await createCourse(centre, {
      titleAr: 'دورة طب بس',
      scope: 'FACULTIES',
      targetFacultyIds: [medId],
    });
    expect(medOnly.status).toBe(201);

    const engList = await listCourses(eng);
    const engTitles = engList.courses.map((c) => c.titleAr);
    expect(engTitles).toContain('دورة الجامعة كلها');
    expect(engTitles).toContain('دورة طب وهندسة');
    expect(engTitles).not.toContain('دورة طب بس');
    expect(engList.permissions.canCreate).toBe(true);
    expect(engList.permissions.canTargetUniversity).toBe(false);
    expect(engList.permissions.targetableFaculties).toHaveLength(1);

    // Direct access to another faculty's course is forbidden with Arabic msg.
    const forbidden = await request(app)
      .get(`/api/training/courses/${medOnly.body.data.id}`)
      .set('Authorization', `Bearer ${eng}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.messageAr).toContain('مش موجهة لكليتك');

    const medList = await listCourses(med);
    expect(medList.courses.map((c) => c.titleAr)).toContain('دورة طب بس');

    // Publish notified targeted faculty managers, not the creator.
    await waitForOutboxIdle();
    const notifications = await NotificationModel.find({
      type: 'TRAINING_COURSE_PUBLISHED',
    }).lean();
    expect(notifications.length).toBeGreaterThan(0);
  });

  it('faculty manager cannot create for university or other faculties; own draft hidden from others until published', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');
    const medId = await facultyId('MED');

    const uniAttempt = await createCourse(eng, { scope: 'UNIVERSITY' });
    expect(uniAttempt.status).toBe(403);
    const otherAttempt = await createCourse(eng, {
      scope: 'FACULTIES',
      targetFacultyIds: [medId],
    });
    expect(otherAttempt.status).toBe(403);

    const draft = await createCourse(eng, {
      titleAr: 'مسودة هندسة',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
      status: 'DRAFT',
    });
    expect(draft.status).toBe(201);
    const draftId = draft.body.data.id as string;

    expect((await listCourses(med)).courses.map((c) => c.id)).not.toContain(
      draftId,
    );
    expect(
      (await listCourses(eng, 'MY_DRAFTS')).courses.map((c) => c.id),
    ).toContain(draftId);
    // Centre sees drafts too.
    expect((await listCourses(centre)).courses.map((c) => c.id)).toContain(
      draftId,
    );
    const medGet = await request(app)
      .get(`/api/training/courses/${draftId}`)
      .set('Authorization', `Bearer ${med}`);
    expect(medGet.status).toBe(403);
    expect(medGet.body.error.messageAr).toContain('مسودة');

    // Another faculty cannot publish it; creator can, then centre unpublishes.
    const medPublish = await request(app)
      .post(`/api/training/courses/${draftId}/publish`)
      .set('Authorization', `Bearer ${med}`)
      .send({});
    expect(medPublish.status).toBe(403);

    const published = await request(app)
      .post(`/api/training/courses/${draftId}/publish`)
      .set('Authorization', `Bearer ${eng}`)
      .send({});
    expect(published.status).toBe(200);
    expect(published.body.data.status).toBe('PUBLISHED');
    // Still not visible to medicine (engineering-only scope).
    expect((await listCourses(med)).courses.map((c) => c.id)).not.toContain(
      draftId,
    );

    const unpublished = await request(app)
      .post(`/api/training/courses/${draftId}/unpublish`)
      .set('Authorization', `Bearer ${centre}`)
      .send({});
    expect(unpublished.status).toBe(200);
    expect(unpublished.body.data.status).toBe('DRAFT');
  });

  it('evaluation: once only, creator and reviewer blocked, averages shown, opens after course date', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const deputy = await demoSignIn('center.deputy@mnu.edu.eg');
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const reviewer = await demoSignIn('reviewer1@mnu.edu.eg');
    const engId = await facultyId('ENG');

    const past = await createCourse(eng, {
      titleAr: 'دورة منتهية للتقييم',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
      startsAt: new Date(Date.now() - 2 * DAY).toISOString(),
    });
    expect(past.status).toBe(201);
    const courseId = past.body.data.id as string;
    const ratings = {
      overallRating: 5,
      lecturerRating: 4,
      contentRating: 4,
      organizationRating: 5,
      benefitRating: 5,
      notesAr: 'ممتازة',
    };

    const creatorAttempt = await request(app)
      .post(`/api/training/courses/${courseId}/evaluations`)
      .set('Authorization', `Bearer ${eng}`)
      .send(ratings);
    expect(creatorAttempt.status).toBe(403);
    expect(creatorAttempt.body.error.messageAr).toContain('ما يقيمهاش');

    const reviewerAttempt = await request(app)
      .post(`/api/training/courses/${courseId}/evaluations`)
      .set('Authorization', `Bearer ${reviewer}`)
      .send(ratings);
    expect(reviewerAttempt.status).toBe(403);

    const first = await request(app)
      .post(`/api/training/courses/${courseId}/evaluations`)
      .set('Authorization', `Bearer ${centre}`)
      .send(ratings);
    expect(first.status).toBe(201);
    expect(first.body.data.evaluationSummary.evaluatorsCount).toBe(1);
    expect(first.body.data.evaluationSummary.averages.overallRating).toBe(5);
    expect(first.body.data.myEvaluation.overallRating).toBe(5);

    const second = await request(app)
      .post(`/api/training/courses/${courseId}/evaluations`)
      .set('Authorization', `Bearer ${centre}`)
      .send(ratings);
    expect(second.status).toBe(409);
    expect(second.body.error.messageAr).toContain('مرة واحدة');

    const deputyEval = await request(app)
      .post(`/api/training/courses/${courseId}/evaluations`)
      .set('Authorization', `Bearer ${deputy}`)
      .send({ ...ratings, overallRating: 3 });
    expect(deputyEval.status).toBe(201);
    expect(deputyEval.body.data.evaluationSummary.evaluatorsCount).toBe(2);
    expect(deputyEval.body.data.evaluationSummary.averages.overallRating).toBe(4);

    // Upcoming course: evaluation not open yet.
    const upcoming = await createCourse(centre, {
      titleAr: 'دورة قادمة',
      startsAt: new Date(Date.now() + 5 * DAY).toISOString(),
    });
    const early = await request(app)
      .post(`/api/training/courses/${upcoming.body.data.id}/evaluations`)
      .set('Authorization', `Bearer ${eng}`)
      .send(ratings);
    expect(early.status).toBe(403);
    expect(early.body.error.messageAr).toContain('بعد ميعاد الدورة');
  });

  it('attachments: photo + report upload, download, wrong format rejected, delete', async () => {
    const eng = await demoSignIn('eng.quality@mnu.edu.eg');
    const med = await demoSignIn('med.quality@mnu.edu.eg');
    const engId = await facultyId('ENG');
    const created = await createCourse(eng, {
      titleAr: 'دورة بالمرفقات',
      scope: 'FACULTIES',
      targetFacultyIds: [engId],
      startsAt: new Date(Date.now() - DAY).toISOString(),
    });
    const courseId = created.body.data.id as string;

    const photo = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${eng}`)
      .field('kind', 'PHOTO')
      .attach('file', pngBuffer(), 'صورة-الدورة.png');
    expect(photo.status).toBe(201);
    expect(photo.body.data.attachments).toHaveLength(1);
    expect(photo.body.data.attachments[0].fileFormat).toBe('PNG');

    const report = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${eng}`)
      .field('kind', 'ANALYSIS_REPORT')
      .attach('file', pdfBuffer(), 'تحليل-النتائج.pdf');
    expect(report.status).toBe(201);
    expect(report.body.data.attachments).toHaveLength(2);

    // A PDF renamed as photo is rejected by magic bytes.
    const wrong = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${eng}`)
      .field('kind', 'PHOTO')
      .attach('file', pdfBuffer(), 'صورة.png');
    expect(wrong.status).toBe(400);

    // Other faculty cannot upload to or download from this course.
    const medUpload = await request(app)
      .post(`/api/training/courses/${courseId}/attachments`)
      .set('Authorization', `Bearer ${med}`)
      .field('kind', 'PHOTO')
      .attach('file', pngBuffer(), 'x.png');
    expect(medUpload.status).toBe(403);

    const attachmentId = report.body.data.attachments[1].id as string;
    const download = await request(app)
      .get(`/api/training/courses/${courseId}/attachments/${attachmentId}/file`)
      .set('Authorization', `Bearer ${eng}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');

    const deleted = await request(app)
      .delete(`/api/training/courses/${courseId}/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${eng}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.attachments).toHaveLength(1);
  });

  it('reviewer is read-only and system admin has no training role', async () => {
    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const reviewer = await demoSignIn('reviewer1@mnu.edu.eg');
    const admin = await demoSignIn('admin@mnu.edu.eg');
    const created = await createCourse(centre, { titleAr: 'دورة للعرض' });
    expect(created.status).toBe(201);

    const reviewerList = await listCourses(reviewer);
    expect(reviewerList.courses.map((c) => c.titleAr)).toContain(
      'دورة للعرض',
    );
    expect(reviewerList.permissions.canCreate).toBe(false);

    const reviewerCreate = await createCourse(reviewer);
    expect(reviewerCreate.status).toBe(403);

    const adminList = await request(app)
      .get('/api/training/courses')
      .set('Authorization', `Bearer ${admin}`);
    expect(adminList.status).toBe(403);
    expect(adminList.body.error.messageAr).toContain('الإعداد بس');
  });

  it('light demo seed is idempotent: 4 courses, past course has attachments + evaluations', async () => {
    const { seedChecklistDemoData } = await import('../seeds/seed.js');
    await seedChecklistDemoData();
    const previousEvalFormUrl = process.env.SEED_TRAINING_EVAL_FORM_URL;
    delete process.env.SEED_TRAINING_EVAL_FORM_URL;
    let first: { createdCourses: number };
    try {
      first = await seedTrainingDemoData();
    } finally {
      if (previousEvalFormUrl === undefined) {
        delete process.env.SEED_TRAINING_EVAL_FORM_URL;
      } else {
        process.env.SEED_TRAINING_EVAL_FORM_URL = previousEvalFormUrl;
      }
    }
    expect(first.createdCourses).toBe(4);
    const second = await seedTrainingDemoData();
    expect(second.createdCourses).toBe(0);

    const centre = await demoSignIn('center.director@mnu.edu.eg');
    const list = await listCourses(centre);
    expect(list.courses).toHaveLength(4);
    const past = list.courses.find((c) =>
      c.titleAr.includes('الدراسة الذاتية'),
    )!;
    expect(past.evaluatorsCount).toBe(3);
    expect(past.attachmentsCount).toBe(3);
    expect(past.overallAverage).toBe(4.7);

    const detail = await request(app)
      .get(`/api/training/courses/${past.id}`)
      .set('Authorization', `Bearer ${centre}`);
    expect(detail.status).toBe(200);
    const dto = detail.body.data as TrainingCourseDto;
    expect(dto.attachments.map((a) => a.kind).sort()).toEqual([
      'ANALYSIS_REPORT',
      'PHOTO',
      'REPORT',
    ]);
    expect(dto.externalFormUrl).toBeNull();
  });
});
