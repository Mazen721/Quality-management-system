import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express, { type Express } from 'express';
import ExcelJS from 'exceljs';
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
import {
  ALLOWED_FILE_FORMATS,
  API_ERROR_CODES,
  EMAIL_DELIVERY_STATUSES,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_STATUSES,
  USER_ROLES,
  type EventDetailDto,
  type FacultyDashboardDto,
  type ProgramDashboardDto,
  type UniversityDashboardDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { errorHandler } from '../middlewares/errorHandler.js';
import { createRateLimiter } from '../middlewares/rateLimiter.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import {
  AuditService,
  sanitizeStateSnapshot,
} from '../modules/audit/audit.service.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';
import { PdfReportRenderer } from '../modules/reports/pdf-report.renderer.js';
import { UserModel } from '../modules/users/user.model.js';
import type { IMailProvider } from '../providers/mail/mail.interface.js';
import { setMailProviderForTests } from '../providers/mail/nodemailer.provider.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function buildMinimalPdfBuffer(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n%QMS-Phase7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
    'utf8',
  );
}

function binaryResponseParser(
  res: NodeJS.ReadableStream,
  callback: (err: Error | null, data: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  });
  res.on('end', () => callback(null, Buffer.concat(chunks)));
  res.on('error', (err: Error) => callback(err, Buffer.alloc(0)));
}

describe('Phase 7 cross-cutting integration: security hardening, dashboard isolation, notification suppression, and scoped exports', () => {
  let mongod: MongoMemoryServer;
  let app: Express;
  let tempStorageDir: string;

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app).post('/api/auth/demo-login').send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qms-phase7-'));
    process.env.STORAGE_LOCAL_DIR = tempStorageDir;
    process.env.SMTP_ENABLED = 'false';
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60_000);

  afterEach(async () => {
    setMailProviderForTests(null);
    await NotificationsService.waitForPendingEmails();
  });

  afterAll(async () => {
    await PdfReportRenderer.closeBrowser();
    await mongoose.disconnect();
    await mongod.stop();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  }, 30_000);

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
    process.env.ENABLE_DEMO_LOGIN = 'true';
    await seedInstitutionalData();
  });

  it('returns 429 RATE_LIMITED Arabic envelope when rate limit is exceeded and 413 on oversized JSON payloads', async () => {
    const limitedApp = express();
    limitedApp.use(
      '/limited',
      createRateLimiter({
        windowMs: 60_000,
        limit: 2,
        messageAr: 'تم تجاوز الحد المسموح للطلبات.',
        skip: () => false,
      }),
      (_req, res) => res.json({ success: true }),
    );
    limitedApp.use(errorHandler);

    expect((await request(limitedApp).get('/limited')).status).toBe(200);
    expect((await request(limitedApp).get('/limited')).status).toBe(200);

    const blocked = await request(limitedApp).get('/limited');
    expect(blocked.status).toBe(429);
    expect(blocked.body.success).toBe(false);
    expect(blocked.body.error.code).toBe(API_ERROR_CODES.RATE_LIMITED);
    expect(blocked.body.error.messageAr).toBe('تم تجاوز الحد المسموح للطلبات.');

    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const oversizedTitle = 'أ'.repeat(1_200_000);
    const oversizedRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ titleAr: oversizedTitle });
    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.body.success).toBe(false);
    expect(oversizedRes.body.error.messageAr).toMatch(/الحد الأقصى/);
  });

  it('redacts sensitive credentials in AuditService snapshots while preserving safe fields like tokenVersion', async () => {
    const sanitized = sanitizeStateSnapshot({
      email: 'user@mnu.edu.eg',
      password: 'plain-password',
      passwordHash: '$2b$12$hash',
      refreshToken: 'rt-secret',
      refreshTokenHash: 'rth-secret',
      accessToken: 'at-secret',
      apiKey: 'key-123',
      jwtSecret: 'jwt-secret',
      tokenVersion: 3,
      nested: {
        currentPassword: 'old',
        authorization: 'Bearer abc',
        role: USER_ROLES.REVIEWER,
      },
    });

    expect(sanitized).toEqual({
      email: 'user@mnu.edu.eg',
      password: '[REDACTED]',
      passwordHash: '[REDACTED]',
      refreshToken: '[REDACTED]',
      refreshTokenHash: '[REDACTED]',
      accessToken: '[REDACTED]',
      apiKey: '[REDACTED]',
      jwtSecret: '[REDACTED]',
      tokenVersion: 3,
      nested: {
        currentPassword: '[REDACTED]',
        authorization: '[REDACTED]',
        role: USER_ROLES.REVIEWER,
      },
    });

    const admin = await UserModel.findOne({ email: 'admin@mnu.edu.eg' }).orFail();
    await AuditService.record({
      actor: {
        id: admin._id,
        email: admin.email,
        fullNameAr: admin.fullNameAr,
        role: USER_ROLES.SYSTEM_ADMIN,
        jobTitleAr: admin.jobTitleAr,
      },
      action: 'SECURITY_REDACTION_CHECK',
      summaryAr: 'التحقق من حجب الحقول الحساسة في سجل التدقيق',
      entityType: POLYMORPHIC_ENTITY_TYPES.USER,
      entityId: admin._id,
      afterState: {
        email: admin.email,
        passwordHash: 'should-not-leak',
        tokenVersion: 2,
      },
    });

    const recorded = await AuditLogModel.findOne({
      action: 'SECURITY_REDACTION_CHECK',
    }).orFail();
    expect(recorded.afterState).toEqual({
      email: admin.email,
      passwordHash: '[REDACTED]',
      tokenVersion: 2,
    });
  });

  it('computes 0% fallback on zero-slot dashboards, excludes CANCELLED slots from rates, and enforces 3-level RBAC isolation', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const sysAdminToken = await demoSignIn('admin@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const csFaculty = await FacultyModel.findOne({ code: 'CSCI' }).orFail();
    const engPrograms = await ProgramModel.find({
      facultyId: engFaculty._id,
      isActive: true,
    })
      .sort({ code: 1 })
      .lean();
    const csProgram = await ProgramModel.findOne({
      facultyId: csFaculty._id,
      isActive: true,
    }).orFail();
    const reviewer = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).orFail();

    // Zero-slot baseline returns 0% without division-by-zero
    const emptyFacultyDash = await request(app)
      .get(`/api/dashboards/faculties/${engFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(emptyFacultyDash.status).toBe(200);
    expect((emptyFacultyDash.body.data as FacultyDashboardDto).combinedSummary.completionRate).toBe(0);

    const emptyProgramDash = await request(app)
      .get(`/api/dashboards/programs/${engPrograms[0]!._id.toHexString()}`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(emptyProgramDash.status).toBe(200);
    expect((emptyProgramDash.body.data as ProgramDashboardDto).readinessScore).toBe(0);

    // Create ALL_PROGRAMS event -> approve ENG program 1, cancel ENG program 2
    const eventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'تقييم جاهزية البرامج الأكاديمية',
        documentCategoryAr: 'تقرير البرنامج',
        descriptionAr: 'تقييم البرامج السنوي',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.IMPORTANT,
        scope: EVENT_SCOPES.ALL_PROGRAMS,
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: true,
      });
    expect(eventRes.status).toBe(201);
    const event = eventRes.body.data as EventDetailDto;

    const engSlot1 = event.submissions.find(
      (s) => s.programId === engPrograms[0]!._id.toHexString(),
    )!;
    const engSlot2 = event.submissions.find(
      (s) => s.programId === engPrograms[1]!._id.toHexString(),
    )!;

    await request(app)
      .post(`/api/submissions/${engSlot1.id}/versions`)
      .set('Authorization', `Bearer ${engDirectorToken}`)
      .attach('file', buildMinimalPdfBuffer(), {
        filename: 'prog1.pdf',
        contentType: 'application/pdf',
      });
    await request(app)
      .patch(`/api/submissions/${engSlot1.id}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ reviewerId: reviewer._id.toHexString() });
    await request(app)
      .patch(`/api/submissions/${engSlot1.id}/status`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ toStatus: SUBMISSION_STATUSES.REVIEWED });
    await request(app)
      .patch(`/api/submissions/${engSlot1.id}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED });

    await request(app)
      .patch(`/api/submissions/${engSlot2.id}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.CANCELLED,
        noteAr: 'تم إلغاء الطلب لتجميد البرنامج هذا الفصل.',
      });

    // ENG has 2 slots total, 1 cancelled -> activeSlots = 1, finallyApproved = 1 -> 100%
    const engDash = await request(app)
      .get(`/api/dashboards/faculties/${engFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(engDash.status).toBe(200);
    const engData = engDash.body.data as FacultyDashboardDto;
    expect(engData.programLevelSummary.totalSlots).toBe(2);
    expect(engData.programLevelSummary.cancelledCount).toBe(1);
    expect(engData.programLevelSummary.activeSlots).toBe(1);
    expect(engData.programLevelSummary.completionRate).toBe(100);
    expect(engData.facultyLevelSummary.totalSlots).toBe(0);

    // University dashboard reflects 1 approved out of (5 total - 1 cancelled = 4 active) = 25%
    const uniDash = await request(app)
      .get('/api/dashboards/university')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(uniDash.status).toBe(200);
    const uniData = uniDash.body.data as UniversityDashboardDto;
    expect(uniData.summary.activeSlots).toBe(4);
    expect(uniData.summary.completionRate).toBe(25);

    const deniedCases: Array<{
      token: string;
      endpoint: string;
      status: number;
      code: string;
    }> = [
      {
        token: sysAdminToken,
        endpoint: '/api/dashboards/university',
        status: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
      {
        token: reviewerToken,
        endpoint: `/api/dashboards/faculties/${engFaculty._id.toHexString()}`,
        status: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
      {
        token: engDirectorToken,
        endpoint: `/api/dashboards/faculties/${csFaculty._id.toHexString()}`,
        status: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: engDirectorToken,
        endpoint: `/api/dashboards/programs/${csProgram._id.toHexString()}`,
        status: 403,
        code: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: engDirectorToken,
        endpoint: `/api/dashboards/programs/${engPrograms[0]!._id.toHexString()}?visibilityMode=staged`,
        status: 403,
        code: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
    ];

    for (const c of deniedCases) {
      const res = await request(app)
        .get(c.endpoint)
        .set('Authorization', `Bearer ${c.token}`);
      expect(res.status).toBe(c.status);
      expect(res.body.error.code).toBe(c.code);
    }
  });

  it('suppresses notifications for hidden events and records FAILED emailStatus without blocking HTTP when SMTP throws', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();

    const throwingMailProvider: IMailProvider = {
      async sendMail() {
        throw new Error('SMTP socket ETIMEDOUT');
      },
    };
    setMailProviderForTests(throwingMailProvider);

    // Hidden event -> zero notifications created
    const hiddenRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة حدث غير ظاهر',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'لا ينتج إشعارات قبل النشر',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 5,
        isVisibleToUnits: false,
      });
    expect(hiddenRes.status).toBe(201);
    expect(await NotificationModel.countDocuments({})).toBe(0);

    // Publish event while SMTP throws -> HTTP 200 succeeds and notification stores FAILED
    const publishRes = await request(app)
      .patch(`/api/events/${(hiddenRes.body.data as EventDetailDto).id}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: true });
    expect(publishRes.status).toBe(200);

    await NotificationsService.waitForPendingEmails();

    const notif = await NotificationModel.findOne({
      eventId: (hiddenRes.body.data as EventDetailDto).id,
    }).orFail();
    expect(notif.emailStatus).toBe(EMAIL_DELIVERY_STATUSES.FAILED);
    expect(notif.emailError).toContain('SMTP socket ETIMEDOUT');

    // Re-hiding the event hides notifications from director list & unreadCount
    const rehideRes = await request(app)
      .patch(`/api/events/${(hiddenRes.body.data as EventDetailDto).id}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: false });
    expect(rehideRes.status).toBe(200);

    const listRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(0);
    expect(listRes.body.data.unreadCount).toBe(0);
  });

  it('scopes submission .xlsx/.pdf exports by faculty/visibility and enforces audit-log export RBAC', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const sysAdminToken = await demoSignIn('admin@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const csFaculty = await FacultyModel.findOne({ code: 'CSCI' }).orFail();

    await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'تقرير منشور للهندسة',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'تقرير مطلوب',
        dueDate: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.URGENT,
        scope: EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES,
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: true,
      });

    await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة سرية لا تصدر للوحدة',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'مسودة',
        dueDate: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: false,
      });

    // Center Excel includes reviewer column & both faculties
    const centerExcelRes = await request(app)
      .get('/api/reports/submissions/excel')
      .set('Authorization', `Bearer ${centerToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(centerExcelRes.status).toBe(200);
    const centerWb = new ExcelJS.Workbook();
    await centerWb.xlsx.load(centerExcelRes.body as unknown as ArrayBuffer);
    const centerSheet = centerWb.getWorksheet('تقرير التسليمات')!;
    expect(centerSheet.views[0]?.rightToLeft).toBe(true);
    const centerHeaderTexts = (centerSheet.getRow(5).values as unknown[]).map(String);
    expect(centerHeaderTexts).toContain('المراجع المسند');

    // Director Excel excludes hidden event, excludes other faculties, and hides المراجع المسند column
    const dirExcelRes = await request(app)
      .get('/api/reports/submissions/excel')
      .set('Authorization', `Bearer ${engDirectorToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(dirExcelRes.status).toBe(200);
    const dirWb = new ExcelJS.Workbook();
    await dirWb.xlsx.load(dirExcelRes.body as unknown as ArrayBuffer);
    const dirSheet = dirWb.getWorksheet('تقرير التسليمات')!;
    const dirHeaderTexts = (dirSheet.getRow(5).values as unknown[]).map(String);
    expect(dirHeaderTexts).not.toContain('المراجع المسند');
    const dirDataRowsText: string[] = [];
    for (let r = 6; r <= dirSheet.rowCount; r += 1) {
      dirDataRowsText.push((dirSheet.getRow(r).values as unknown[]).map(String).join(' '));
    }
    const dirAllText = dirDataRowsText.join('\n');
    expect(dirAllText).toContain('تقرير منشور للهندسة');
    expect(dirAllText).not.toContain('مسودة سرية');

    // Cross-faculty report export denied with 403 FORBIDDEN_SCOPE
    const crossFacultyPdf = await request(app)
      .get(`/api/reports/submissions/pdf?facultyId=${csFaculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(crossFacultyPdf.status).toBe(403);
    expect(crossFacultyPdf.body.error.code).toBe(API_ERROR_CODES.FORBIDDEN_SCOPE);

    // Audit-log exports: SYSTEM_ADMIN ONLY (owner decision 2026-12-01),
    // denied for centre admin, director & reviewer
    const auditExcelRes = await request(app)
      .get('/api/audit-logs/export/excel')
      .set('Authorization', `Bearer ${sysAdminToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(auditExcelRes.status).toBe(200);
    const auditWb = new ExcelJS.Workbook();
    await auditWb.xlsx.load(auditExcelRes.body as unknown as ArrayBuffer);
    expect(auditWb.getWorksheet('سجل التدقيق')?.views[0]?.rightToLeft).toBe(true);

    const auditPdfRes = await request(app)
      .get('/api/audit-logs/export/pdf')
      .set('Authorization', `Bearer ${sysAdminToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(auditPdfRes.status).toBe(200);
    expect((auditPdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const centreDeniedAuditExport = await request(app)
      .get('/api/audit-logs/export/pdf')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(centreDeniedAuditExport.status).toBe(403);
    expect(centreDeniedAuditExport.body.error.code).toBe(
      API_ERROR_CODES.FORBIDDEN_ROLE,
    );

    const deniedAuditExport = await request(app)
      .get('/api/audit-logs/export/excel')
      .set('Authorization', `Bearer ${reviewerToken}`);
    expect(deniedAuditExport.status).toBe(403);
    expect(deniedAuditExport.body.error.code).toBe(API_ERROR_CODES.FORBIDDEN_ROLE);
  }, 20_000);
});
