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
  SUBMISSION_STATUSES,
  USER_ROLES,
} from '@qms/shared';
import { createApp } from '../app.js';
import {
  AuditLogModel,
  ImmutableAuditLogError,
} from '../modules/audit/audit-log.model.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { seedInstitutionalData } from '../seeds/seed.js';

describe('Phase 2 integration: auth, demo-login, RBAC, soft-deactivation, and audit immutability', () => {
  let mongod: MongoMemoryServer;
  let app: Express;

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

  it('authenticates with credentials, rotates refresh cookie, revokes on logout, and logs audit events', async () => {
    const agent = request.agent(app);

    const badRes = await agent
      .post('/api/auth/login')
      .send({ email: 'admin@mnu.edu.eg', password: 'WrongPassword1' });
    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe(API_ERROR_CODES.UNAUTHENTICATED);

    const loginRes = await agent
      .post('/api/auth/login')
      .send({ email: 'admin@mnu.edu.eg', password: 'QmsPass123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.user.email).toBe('admin@mnu.edu.eg');
    expect(typeof loginRes.body.data.accessToken).toBe('string');
    expect((loginRes.body.data.accessToken as string).length).toBeGreaterThan(20);

    const cookiesHeader = loginRes.headers['set-cookie'];
    expect(cookiesHeader).toBeDefined();
    expect(String(cookiesHeader)).toContain('qms_refresh_token=');
    expect(String(cookiesHeader)).toContain('HttpOnly');

    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(typeof refreshRes.body.data.accessToken).toBe('string');
    expect((refreshRes.body.data.accessToken as string).length).toBeGreaterThan(20);

    const meRes = await agent
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe(USER_ROLES.SYSTEM_ADMIN);

    const logoutRes = await agent
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`);
    expect(logoutRes.status).toBe(200);

    const refreshAfterLogout = await agent.post('/api/auth/refresh');
    expect(refreshAfterLogout.status).toBe(401);

    const auditActions = await AuditLogModel.find().distinct('action');
    expect(auditActions).toContain('AUTH_LOGIN_FAILED');
    expect(auditActions).toContain('AUTH_LOGIN_SUCCESS');
    expect(auditActions).toContain('AUTH_LOGOUT');
  });

  it('detects refresh token reuse, revokes the session, and rejects both old and rotated tokens', async () => {
    function refreshCookiePair(
      setCookie: string | string[] | undefined,
    ): string {
      const list = Array.isArray(setCookie)
        ? setCookie
        : setCookie
          ? [setCookie]
          : [];
      const cookie = list.find((entry) =>
        entry.startsWith('qms_refresh_token='),
      );
      if (!cookie) throw new Error('Refresh cookie was not issued');
      return cookie.split(';')[0]!;
    }

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@mnu.edu.eg', password: 'QmsPass123!' });
    expect(loginRes.status).toBe(200);
    const firstCookie = refreshCookiePair(loginRes.headers['set-cookie']);

    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', firstCookie);
    expect(refreshRes.status).toBe(200);
    const secondCookie = refreshCookiePair(refreshRes.headers['set-cookie']);
    expect(secondCookie).not.toBe(firstCookie);

    // Replaying the already-rotated token is detected as reuse and revokes
    // the active session (bumps tokenVersion + clears stored hash).
    const reuseRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', firstCookie);
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe(API_ERROR_CODES.SESSION_REVOKED);

    const afterRevokeRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', secondCookie);
    expect(afterRevokeRes.status).toBe(401);
    expect(afterRevokeRes.body.error.code).toBe(API_ERROR_CODES.SESSION_REVOKED);

    const admin = await UserModel.findOne({ email: 'admin@mnu.edu.eg' })
      .select('+refreshTokenHash')
      .orFail();
    expect(admin.refreshTokenHash).toBeNull();
    expect(admin.tokenVersion).toBeGreaterThan(0);
  });

  it('returns one generic invalid-credentials message for unknown and disabled accounts', async () => {
    const unknownRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@mnu.edu.eg', password: 'QmsPass123!' });
    expect(unknownRes.status).toBe(401);

    const reviewer = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).orFail();
    reviewer.isActive = false;
    await reviewer.save();

    const disabledRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'reviewer1@mnu.edu.eg', password: 'QmsPass123!' });
    expect(disabledRes.status).toBe(401);
    expect(disabledRes.body.error.messageAr).toBe(
      unknownRes.body.error.messageAr,
    );
    expect(disabledRes.body.error.code).toBe(unknownRes.body.error.code);
  });

  it('serves showcase demo-login across all 4 roles when ENABLE_DEMO_LOGIN=true and returns 404 when disabled', async () => {
    const accountsRes = await request(app).get('/api/auth/demo-accounts');
    expect(accountsRes.status).toBe(200);

    const accounts = accountsRes.body.data.accounts as Array<{
      role: string;
      jobTitleAr: string;
      email: string;
    }>;
    const roles = new Set(accounts.map((a) => a.role));
    expect(roles).toEqual(
      new Set([
        USER_ROLES.SYSTEM_ADMIN,
        USER_ROLES.CENTER_ADMIN,
        USER_ROLES.FACULTY_UNIT_DIRECTOR,
        USER_ROLES.REVIEWER,
      ]),
    );

    const centerTitles = accounts
      .filter((a) => a.role === USER_ROLES.CENTER_ADMIN)
      .map((a) => a.jobTitleAr);
    expect(centerTitles).toContain('مدير المركز');
    expect(centerTitles).toContain('نائب مدير المركز');

    const demoLoginRes = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'center.deputy@mnu.edu.eg' });
    expect(demoLoginRes.status).toBe(200);
    expect(demoLoginRes.body.data.user.jobTitleAr).toBe('نائب مدير المركز');

    const demoAudit = await AuditLogModel.findOne({ action: 'AUTH_DEMO_LOGIN' });
    expect(demoAudit).not.toBeNull();
    expect(demoAudit?.actorJobTitleAr).toBe('نائب مدير المركز');

    process.env.ENABLE_DEMO_LOGIN = 'false';

    const disabledAccounts = await request(app).get('/api/auth/demo-accounts');
    expect(disabledAccounts.status).toBe(404);
    expect(disabledAccounts.body.error.code).toBe(
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
    );

    const disabledLogin = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'center.deputy@mnu.edu.eg' });
    expect(disabledLogin.status).toBe(404);
    expect(disabledLogin.body.error.code).toBe(
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
    );
  });

  it('immediately revokes active sessions upon deactivation and flags active UNDER_REVIEW submissions for deactivated reviewers', async () => {
    const adminLogin = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'admin@mnu.edu.eg' });
    const adminToken = adminLogin.body.data.accessToken as string;

    const reviewerAgent = request.agent(app);
    const reviewerLogin = await reviewerAgent
      .post('/api/auth/demo-login')
      .send({ email: 'reviewer1@mnu.edu.eg' });
    const reviewerToken = reviewerLogin.body.data.accessToken as string;
    const reviewerId = reviewerLogin.body.data.user.id as string;

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const submissionInsert = await mongoose.connection
      .collection('submissions')
      .insertOne({
        eventId: new mongoose.Types.ObjectId(),
        targetType: 'FACULTY',
        facultyId: engFaculty._id,
        programId: null,
        status: SUBMISSION_STATUSES.UNDER_REVIEW,
        assignedReviewerId: new mongoose.Types.ObjectId(reviewerId),
        requiresReviewerReassignment: false,
      });

    const deactivateRes = await request(app)
      .patch(`/api/users/${reviewerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.isActive).toBe(false);

    const staleAccessRes = await reviewerAgent
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(staleAccessRes.status).toBe(401);
    expect(staleAccessRes.body.error.code).toBe(
      API_ERROR_CODES.SESSION_REVOKED,
    );

    const staleRefreshRes = await reviewerAgent.post('/api/auth/refresh');
    expect(staleRefreshRes.status).toBe(401);

    const reloginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'reviewer1@mnu.edu.eg', password: 'QmsPass123!' });
    expect(reloginRes.status).toBe(401);

    const updatedSubmission = await mongoose.connection
      .collection('submissions')
      .findOne({ _id: submissionInsert.insertedId });
    expect(updatedSubmission?.requiresReviewerReassignment).toBe(true);
  });

  it('enforces RBAC role guards and FACULTY_UNIT_DIRECTOR hierarchy query scoping', async () => {
    const centerLogin = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'center.director@mnu.edu.eg' });
    const centerToken = centerLogin.body.data.accessToken as string;

    const reviewersListRes = await request(app)
      .get('/api/users?role=REVIEWER&isActive=true')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(reviewersListRes.status).toBe(200);
    expect(reviewersListRes.body.data.length).toBeGreaterThanOrEqual(2);

    const forbiddenUsersRes = await request(app)
      .get('/api/users?role=SYSTEM_ADMIN')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(forbiddenUsersRes.status).toBe(403);
    expect(forbiddenUsersRes.body.error.code).toBe(
      API_ERROR_CODES.FORBIDDEN_ROLE,
    );

    const engDirectorLogin = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'eng.quality@mnu.edu.eg' });
    const engToken = engDirectorLogin.body.data.accessToken as string;
    const engFacultyId = engDirectorLogin.body.data.user.facultyId as string;

    const medFaculty = await FacultyModel.findOne({ code: 'MED' }).orFail();

    const scopedFaculties = await request(app)
      .get('/api/faculties')
      .set('Authorization', `Bearer ${engToken}`);
    expect(scopedFaculties.status).toBe(200);
    expect(scopedFaculties.body.data).toHaveLength(1);
    expect(scopedFaculties.body.data[0].id).toBe(engFacultyId);

    // Even when requesting MED's facultyId, backend forces actor.facultyId
    const scopedPrograms = await request(app)
      .get(`/api/programs?facultyId=${medFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(scopedPrograms.status).toBe(200);
    expect(scopedPrograms.body.data.length).toBeGreaterThan(0);
    for (const program of scopedPrograms.body.data as Array<{
      facultyId: string;
    }>) {
      expect(program.facultyId).toBe(engFacultyId);
    }
  });

  it('blocks hard-delete on referenced Faculty, Program, and User (409 ENTITY_HAS_HISTORY) while allowing unreferenced deletion', async () => {
    const adminLogin = await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'admin@mnu.edu.eg' });
    const adminToken = adminLogin.body.data.accessToken as string;

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const deleteReferencedFaculty = await request(app)
      .delete(`/api/faculties/${engFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteReferencedFaculty.status).toBe(409);
    expect(deleteReferencedFaculty.body.error.code).toBe(
      API_ERROR_CODES.ENTITY_HAS_HISTORY,
    );

    const engProgram = await ProgramModel.findOne({ code: 'ENG-SE' }).orFail();
    await mongoose.connection.collection('submissions').insertOne({
      eventId: new mongoose.Types.ObjectId(),
      targetType: 'PROGRAM',
      facultyId: engFaculty._id,
      programId: engProgram._id,
      status: SUBMISSION_STATUSES.REQUIRED,
    });

    const deleteReferencedProgram = await request(app)
      .delete(`/api/programs/${engProgram._id.toHexString()}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteReferencedProgram.status).toBe(409);
    expect(deleteReferencedProgram.body.error.code).toBe(
      API_ERROR_CODES.ENTITY_HAS_HISTORY,
    );

    const reviewerUser = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).orFail();
    await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'reviewer1@mnu.edu.eg' });
    await expect(
      UserModel.findOneAndDelete({ _id: reviewerUser._id }),
    ).rejects.toThrow(/لا يمكن حذف المستخدم/);

    // Unreferenced faculty & program can be created and deleted cleanly
    const tempFacultyRes = await request(app)
      .post('/api/faculties')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nameAr: 'كلية الصيدلة التجريبية', code: 'PHARM-TMP' });
    expect(tempFacultyRes.status).toBe(201);

    const deleteTempFaculty = await request(app)
      .delete(`/api/faculties/${tempFacultyRes.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteTempFaculty.status).toBe(200);
  });

  const auditMutationOperations: Array<
    [string, (id: mongoose.Types.ObjectId) => Promise<unknown>]
  > = [
    [
      'updateOne',
      (id) =>
        AuditLogModel.updateOne({ _id: id }, { $set: { action: 'TAMPERED' } }),
    ],
    [
      'updateMany',
      (id) =>
        AuditLogModel.updateMany(
          { _id: id },
          { $set: { action: 'TAMPERED' } },
        ),
    ],
    [
      'findOneAndUpdate',
      (id) =>
        AuditLogModel.findOneAndUpdate(
          { _id: id },
          { $set: { action: 'TAMPERED' } },
        ),
    ],
    [
      'replaceOne',
      (id) =>
        AuditLogModel.replaceOne(
          { _id: id },
          {
            actorNameAr: 'معدل',
            actorRole: 'ANONYMOUS',
            actorJobTitleAr: 'معدل',
            action: 'TAMPERED',
            summaryAr: 'محاولة تلاعب',
            entityType: 'AUTH',
            entityId: 'tamper',
            ipAddress: '127.0.0.1',
            userAgent: 'test',
          },
        ),
    ],
    ['deleteOne', (id) => AuditLogModel.deleteOne({ _id: id })],
    ['deleteMany', (id) => AuditLogModel.deleteMany({ _id: id })],
    ['findOneAndDelete', (id) => AuditLogModel.findOneAndDelete({ _id: id })],
  ];

  it.each(auditMutationOperations)(
    'blocks %s on audit_logs via Mongoose immutability pre-hooks',
    async (_opName, invokeMutation) => {
      await request(app)
        .post('/api/auth/demo-login')
        .send({ email: 'admin@mnu.edu.eg' });
      const entry = await AuditLogModel.findOne().orFail();
      await expect(invokeMutation(entry._id)).rejects.toBeInstanceOf(
        ImmutableAuditLogError,
      );
    },
  );

  it('blocks document-level deleteOne() on audit_logs instances', async () => {
    await request(app)
      .post('/api/auth/demo-login')
      .send({ email: 'admin@mnu.edu.eg' });
    const entry = await AuditLogModel.findOne().orFail();
    await expect(entry.deleteOne()).rejects.toBeInstanceOf(
      ImmutableAuditLogError,
    );
  });
});
