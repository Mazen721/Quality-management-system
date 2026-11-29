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
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  SUBMISSION_STATUSES,
  SUBMISSION_TARGET_TYPES,
  type EventDetailDto,
  type EventDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { SubmissionModel } from '../modules/submissions/submission.model.js';
import { seedInstitutionalData } from '../seeds/seed.js';

describe('Phase 3 integration: events 4-scope expansion, visibility isolation, draft auto-sync, manual sync-targets, and closure', () => {
  let mongod: MongoMemoryServer;
  let app: Express;

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/demo-login')
      .send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
    process.env.ENABLE_DEMO_LOGIN = 'true';
    await seedInstitutionalData();
  });

  it.each([
    {
      scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
      expectedSlots: 3,
      expectedTargetType: SUBMISSION_TARGET_TYPES.FACULTY,
    },
    {
      scope: EVENT_SCOPES.SINGLE_FACULTY,
      expectedSlots: 1,
      expectedTargetType: SUBMISSION_TARGET_TYPES.FACULTY,
    },
    {
      scope: EVENT_SCOPES.SINGLE_PROGRAM,
      expectedSlots: 1,
      expectedTargetType: SUBMISSION_TARGET_TYPES.PROGRAM,
    },
    {
      scope: EVENT_SCOPES.ALL_PROGRAMS,
      expectedSlots: 5,
      expectedTargetType: SUBMISSION_TARGET_TYPES.PROGRAM,
    },
  ])(
    'expands $scope into $expectedSlots active-only Submission slots',
    async ({ scope, expectedSlots, expectedTargetType }) => {
      const adminToken = await demoSignIn('admin@mnu.edu.eg');
      const centerToken = await demoSignIn('center.director@mnu.edu.eg');
      const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
      const engProgram = await ProgramModel.findOne({ code: 'ENG-SE' }).orFail();

      // Add an inactive faculty & inactive program to verify inactive units are excluded
      const inactiveFacRes = await request(app)
        .post('/api/faculties')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ nameAr: 'كلية التمريض المعطلة', code: 'NURS-OFF' });
      expect(inactiveFacRes.status).toBe(201);
      await request(app)
        .patch(`/api/faculties/${inactiveFacRes.body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });

      const inactiveProgRes = await request(app)
        .post('/api/programs')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          facultyId: engFaculty._id.toHexString(),
          nameAr: 'برنامج هندسة معطل',
          code: 'ENG-OFF',
          degreeTypeAr: 'بكالوريوس',
        });
      expect(inactiveProgRes.status).toBe(201);
      await request(app)
        .patch(`/api/programs/${inactiveProgRes.body.data.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });

      const createPayload: Record<string, unknown> = {
        titleAr: `حدث اختبار نطاق ${scope}`,
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'تعليمات تفصيلية لاختبار توسيع الجهات المستهدفة.',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.IMPORTANT,
        scope,
        isVisibleToUnits: false,
      };
      if (scope === EVENT_SCOPES.SINGLE_FACULTY) {
        createPayload.targetFacultyId = engFaculty._id.toHexString();
      }
      if (scope === EVENT_SCOPES.SINGLE_PROGRAM) {
        createPayload.targetProgramId = engProgram._id.toHexString();
      }

      const createRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${centerToken}`)
        .send(createPayload);

      expect(createRes.status).toBe(201);
      const detail = createRes.body.data as EventDetailDto;
      expect(detail.progress.totalSlots).toBe(expectedSlots);
      expect(detail.submissions).toHaveLength(expectedSlots);

      for (const slot of detail.submissions) {
        expect(slot.targetType).toBe(expectedTargetType);
        expect(slot.status).toBe(SUBMISSION_STATUSES.REQUIRED);
        expect(slot.facultyId).toBeTruthy();
      }

      if (scope === EVENT_SCOPES.SINGLE_PROGRAM) {
        expect(detail.targetFacultyId).toBe(engFaculty._id.toHexString());
        expect(detail.targetProgramId).toBe(engProgram._id.toHexString());
      }
    },
  );

  it('hides isVisibleToUnits=false events (404 & empty list), enforces faculty isolation, and locks scope once published', async () => {
    const centerToken = await demoSignIn('center.deputy@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const medFaculty = await FacultyModel.findOne({ code: 'MED' }).orFail();

    const hiddenUnivRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث مسودة مخفي عن الكليات',
        documentCategoryAr: 'تقرير البرنامج',
        descriptionAr: 'مسودة قيد الإعداد في مركز الجودة بالجامعة.',
        dueDate: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
        isVisibleToUnits: false,
      });
    expect(hiddenUnivRes.status).toBe(201);
    const univEventId = hiddenUnivRes.body.data.id as string;

    // Faculty Unit Director sees 0 events (even when probing ?isVisibleToUnits=false) and 404 by ID
    const engListHidden = await request(app)
      .get('/api/events?isVisibleToUnits=false')
      .set('Authorization', `Bearer ${engToken}`);
    expect(engListHidden.status).toBe(200);
    expect(engListHidden.body.data).toHaveLength(0);

    const engDetailHidden = await request(app)
      .get(`/api/events/${univEventId}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(engDetailHidden.status).toBe(404);
    expect(engDetailHidden.body.error.code).toBe(
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
    );

    // Reviewer cannot access /api/events at all
    const reviewerEventsRes = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(reviewerEventsRes.status).toBe(403);
    expect(reviewerEventsRes.body.error.code).toBe(
      API_ERROR_CODES.FORBIDDEN_ROLE,
    );

    // Publish event for MED only -> ENG must not see it in list and gets 403 FORBIDDEN_SCOPE by ID
    const medOnlyRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث خاص بكلية الطب فقط',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'تقرير خاص بكلية الطب ولا يظهر لبقية الكليات.',
        dueDate: new Date(Date.now() + 10 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: medFaculty._id.toHexString(),
        isVisibleToUnits: true,
      });
    expect(medOnlyRes.status).toBe(201);
    const medEventId = medOnlyRes.body.data.id as string;

    const engOutOfScopeRes = await request(app)
      .get(`/api/events/${medEventId}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(engOutOfScopeRes.status).toBe(403);
    expect(engOutOfScopeRes.body.error.code).toBe(
      API_ERROR_CODES.FORBIDDEN_SCOPE,
    );

    // Toggle University event to visible -> ENG sees strictly 1 scoped slot
    const publishRes = await request(app)
      .patch(`/api/events/${univEventId}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: true });
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data.hasBeenPublished).toBe(true);
    expect(publishRes.body.data.firstPublishedAt).not.toBeNull();

    const engVisibleList = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${engToken}`);
    expect(engVisibleList.status).toBe(200);
    const listedEvents = engVisibleList.body.data as EventDto[];
    expect(listedEvents).toHaveLength(1);
    expect(listedEvents[0]?.id).toBe(univEventId);
    expect(listedEvents[0]?.progress.totalSlots).toBe(1);

    const engVisibleDetail = await request(app)
      .get(`/api/events/${univEventId}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(engVisibleDetail.status).toBe(200);
    expect((engVisibleDetail.body.data as EventDetailDto).submissions).toHaveLength(1);

    // Changing scope after publication is rejected with 409 STATE_CONFLICT
    const changeScopeAfterPublish = await request(app)
      .patch(`/api/events/${univEventId}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: EVENT_SCOPES.ALL_PROGRAMS });
    expect(changeScopeAfterPublish.status).toBe(409);
    expect(changeScopeAfterPublish.body.error.code).toBe(
      API_ERROR_CODES.STATE_CONFLICT,
    );

    // Toggling back to hidden removes visibility without deleting submission slots
    await request(app)
      .patch(`/api/events/${univEventId}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: false });

    const engAfterRehide = await request(app)
      .get(`/api/events/${univEventId}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(engAfterRehide.status).toBe(404);
    expect(
      await SubmissionModel.countDocuments({ eventId: univEventId }),
    ).toBe(3);
  });

  it('auto-syncs never-published draft events on hierarchy changes while requiring manual sync-targets on published open events', async () => {
    const adminToken = await demoSignIn('admin@mnu.edu.eg');
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');

    const draftUnivRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة جامعة للمزامنة التلقائية',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'تتزامن تلقائياً مع الكليات النشطة طالما لم تُنشر.',
        dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
        isVisibleToUnits: false,
      });
    const draftAllProgRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة برامج للمزامنة التلقائية',
        documentCategoryAr: 'توصيف المقررات',
        descriptionAr: 'تتزامن تلقائياً مع البرامج النشطة طالما لم تُنشر.',
        dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.ALL_PROGRAMS,
        isVisibleToUnits: false,
      });

    const publishedUnivRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث جامعة منشور للمزامنة اليدوية',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'لا تتغير جهاته تلقائياً بعد النشر.',
        dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
        isVisibleToUnits: true,
      });
    const publishedAllProgRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث برامج منشور للمزامنة اليدوية',
        documentCategoryAr: 'تقرير المقررات',
        descriptionAr: 'يتطلب تحديث الجهات المستهدفة يدوياً.',
        dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.ALL_PROGRAMS,
        isVisibleToUnits: true,
      });

    const draftUnivId = draftUnivRes.body.data.id as string;
    const draftAllProgId = draftAllProgRes.body.data.id as string;
    const pubUnivId = publishedUnivRes.body.data.id as string;
    const pubAllProgId = publishedAllProgRes.body.data.id as string;

    // Create a new Faculty and Program while events exist
    const newFacRes = await request(app)
      .post('/api/faculties')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nameAr: 'كلية الصيدلة', code: 'PHARM' });
    expect(newFacRes.status).toBe(201);
    const pharmId = newFacRes.body.data.id as string;

    const newProgRes = await request(app)
      .post('/api/programs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        facultyId: pharmId,
        nameAr: 'برنامج الصيدلة الإكلينيكية',
        code: 'PHARM-CLIN',
        degreeTypeAr: 'بكالوريوس',
      });
    expect(newProgRes.status).toBe(201);

    // Draft events auto-synced (3 -> 4 faculties, 5 -> 6 programs); published events stayed at 3 and 5
    expect(await SubmissionModel.countDocuments({ eventId: draftUnivId })).toBe(4);
    expect(await SubmissionModel.countDocuments({ eventId: draftAllProgId })).toBe(6);
    expect(await SubmissionModel.countDocuments({ eventId: pubUnivId })).toBe(3);
    expect(await SubmissionModel.countDocuments({ eventId: pubAllProgId })).toBe(5);

    // Deactivating PHARM prunes its unsubmitted slots from drafts, then reactivating restores them
    await request(app)
      .patch(`/api/faculties/${pharmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(await SubmissionModel.countDocuments({ eventId: draftUnivId })).toBe(3);
    expect(await SubmissionModel.countDocuments({ eventId: draftAllProgId })).toBe(5);

    await request(app)
      .patch(`/api/faculties/${pharmId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(await SubmissionModel.countDocuments({ eventId: draftUnivId })).toBe(4);
    expect(await SubmissionModel.countDocuments({ eventId: draftAllProgId })).toBe(6);

    // Manual opt-in sync-targets on published events adds exactly 1 slot each and is idempotent
    const syncUnivRes = await request(app)
      .post(`/api/events/${pubUnivId}/sync-targets`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(syncUnivRes.status).toBe(200);
    expect(syncUnivRes.body.data.addedCount).toBe(1);
    expect(syncUnivRes.body.data.event.progress.totalSlots).toBe(4);

    const syncUnivRepeat = await request(app)
      .post(`/api/events/${pubUnivId}/sync-targets`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(syncUnivRepeat.status).toBe(200);
    expect(syncUnivRepeat.body.data.addedCount).toBe(0);

    const syncProgRes = await request(app)
      .post(`/api/events/${pubAllProgId}/sync-targets`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(syncProgRes.status).toBe(200);
    expect(syncProgRes.body.data.addedCount).toBe(1);
    expect(syncProgRes.body.data.event.progress.totalSlots).toBe(6);
  });

  it('computes dynamic overdue state, locks/reopens events via manual closure, and records Arabic audit logs with deputy title', async () => {
    const deputyToken = await demoSignIn('center.deputy@mnu.edu.eg');

    const overdueEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${deputyToken}`)
      .send({
        titleAr: 'حدث متأخر قابل للإغلاق اليدوي',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'اختبار حالة التأخير والإغلاق اليدوي وإعادة الفتح.',
        dueDate: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
        isVisibleToUnits: true,
      });
    expect(overdueEventRes.status).toBe(201);
    const createdDetail = overdueEventRes.body.data as EventDetailDto;
    expect(createdDetail.isOverdue).toBe(true);
    expect(createdDetail.progress.overdueCount).toBe(3);

    const closeRes = await request(app)
      .patch(`/api/events/${createdDetail.id}/closure`)
      .set('Authorization', `Bearer ${deputyToken}`)
      .send({ isClosed: true, reasonAr: 'انتهاء المهلة المحددة للاعتماد' });
    expect(closeRes.status).toBe(200);
    expect((closeRes.body.data as EventDto).isClosed).toBe(true);
    expect((closeRes.body.data as EventDto).isOverdue).toBe(false);

    // Closed event blocks sync-targets with 409 STATE_CONFLICT
    const syncWhileClosed = await request(app)
      .post(`/api/events/${createdDetail.id}/sync-targets`)
      .set('Authorization', `Bearer ${deputyToken}`);
    expect(syncWhileClosed.status).toBe(409);
    expect(syncWhileClosed.body.error.code).toBe(API_ERROR_CODES.STATE_CONFLICT);

    const reopenRes = await request(app)
      .patch(`/api/events/${createdDetail.id}/closure`)
      .set('Authorization', `Bearer ${deputyToken}`)
      .send({ isClosed: false, reasonAr: 'تمديد فترة الاستلام بقرار اللجنة' });
    expect(reopenRes.status).toBe(200);
    expect((reopenRes.body.data as EventDto).isClosed).toBe(false);
    expect((reopenRes.body.data as EventDto).isOverdue).toBe(true);

    const closedAudit = await AuditLogModel.findOne({ action: 'EVENT_CLOSED' });
    expect(closedAudit).not.toBeNull();
    expect(closedAudit?.actorJobTitleAr).toBe('نائب مدير المركز');
    expect(
      await AuditLogModel.exists({ action: 'EVENT_REOPENED' }),
    ).not.toBeNull();
  });

  it('re-syncs draft submission slots when updating scope or targetProgramId prior to publication', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engSe = await ProgramModel.findOne({ code: 'ENG-SE' }).orFail();
    const medMbbs = await ProgramModel.findOne({ code: 'MED-MBBS' }).orFail();
    const medFaculty = await FacultyModel.findOne({ code: 'MED' }).orFail();

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة برنامج قابلة لتغيير النطاق',
        documentCategoryAr: 'توصيف المقررات',
        descriptionAr: 'اختبار تحديث النطاق على مسودة غير منشورة.',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        scope: EVENT_SCOPES.SINGLE_PROGRAM,
        targetProgramId: engSe._id.toHexString(),
        isVisibleToUnits: false,
      });
    expect(createRes.status).toBe(201);
    const eventId = createRes.body.data.id as string;

    // Swap targetProgramId on draft without sending targetFacultyId
    const swapProgramRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ targetProgramId: medMbbs._id.toHexString() });
    expect(swapProgramRes.status).toBe(200);
    const swapped = swapProgramRes.body.data as EventDetailDto;
    expect(swapped.targetFacultyId).toBe(medFaculty._id.toHexString());
    expect(swapped.submissions).toHaveLength(1);
    expect(swapped.submissions[0]?.programId).toBe(medMbbs._id.toHexString());

    // Switch draft scope to UNIVERSITY_ALL_FACULTIES without explicitly nulling targetFacultyId
    const switchScopeRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES });
    expect(switchScopeRes.status).toBe(200);
    const switched = switchScopeRes.body.data as EventDetailDto;
    expect(switched.targetFacultyId).toBeNull();
    expect(switched.targetProgramId).toBeNull();
    expect(switched.submissions).toHaveLength(3);
  });
});
