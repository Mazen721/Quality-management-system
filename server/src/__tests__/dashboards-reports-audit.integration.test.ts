import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import ExcelJS from 'exceljs';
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
  ALLOWED_FILE_FORMATS,
  API_ERROR_CODES,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  SUBMISSION_STATUSES,
  USER_JOB_TITLES_AR,
  type AuditLogDto,
  type EventDetailDto,
  type FacultyDashboardDto,
  type ProgramDashboardDto,
  type UniversityDashboardDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { ProgramModel } from '../modules/hierarchy/program.model.js';
import { PdfReportRenderer } from '../modules/reports/pdf-report.renderer.js';
import { UserModel } from '../modules/users/user.model.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function buildMinimalPdfBuffer(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n%QMS-Phase6\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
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

describe('Phase 6 integration: 3-tier dashboards, RTL Excel/Cairo PDF exports, and read-only Audit Trail', () => {
  let mongod: MongoMemoryServer;
  let app: Express;
  let tempStorageDir: string;

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app).post('/api/auth/demo-login').send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qms-phase6-'));
    process.env.STORAGE_LOCAL_DIR = tempStorageDir;
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60_000);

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

  async function seedWorkflowScenario() {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const sysAdminToken = await demoSignIn('admin@mnu.edu.eg');

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).lean();
    const csFaculty = await FacultyModel.findOne({ code: 'CSCI' }).lean();
    const reviewer1 = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).lean();
    const csProgram = await ProgramModel.findOne({
      facultyId: csFaculty!._id,
    }).lean();
    const engProgram = await ProgramModel.findOne({
      facultyId: engFaculty!._id,
    }).lean();

    const visibleEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'الدراسة الذاتية للبرامج الهندسية والحاسوبية',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'يرجى رفع تقرير الدراسة الذاتية المعتمد.',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.URGENT,
        scope: EVENT_SCOPES.ALL_PROGRAMS,
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: true,
      });
    expect(visibleEventRes.status).toBe(201);
    const visibleEvent = visibleEventRes.body.data as EventDetailDto;

    const engSlot = visibleEvent.submissions.find(
      (s) => s.programId === engProgram!._id.toHexString(),
    )!;

    // Upload v1 -> route -> reviewer approves -> center final approves
    const uploadRes = await request(app)
      .post(`/api/submissions/${engSlot.id}/versions`)
      .set('Authorization', `Bearer ${engDirectorToken}`)
      .field('uploadNoteAr', 'الإصدار الأول للدراسة الذاتية')
      .attach('file', buildMinimalPdfBuffer(), {
        filename: 'self-study-v1.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);

    const routeRes = await request(app)
      .patch(`/api/submissions/${engSlot.id}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        reviewerId: reviewer1!._id.toHexString(),
        noteAr: 'يرجى المراجعة الفنية للوثيقة',
      });
    expect(routeRes.status).toBe(200);

    const reviewedRes = await request(app)
      .patch(`/api/submissions/${engSlot.id}/status`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.REVIEWED,
        noteAr: 'تم استيفاء كافة بنود الدراسة الذاتية',
      });
    expect(reviewedRes.status).toBe(200);

    const finalRes = await request(app)
      .patch(`/api/submissions/${engSlot.id}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
        noteAr: 'اعتماد نهائي من مركز الجودة',
      });
    expect(finalRes.status).toBe(200);

    // Hidden staged event for ENG faculty with a Center note that MUST NOT leak to ENG director
    const hiddenEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'مسودة داخلية سرية لكلية الهندسة',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'مسودة غير منشورة لاختبار العزل.',
        dueDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty!._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: false,
      });
    expect(hiddenEventRes.status).toBe(201);
    const hiddenEvent = hiddenEventRes.body.data as EventDetailDto;
    const hiddenSlotId = hiddenEvent.submissions[0]!.id;

    await request(app)
      .post(`/api/submissions/${hiddenSlotId}/notes`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ contentAr: 'ملاحظة داخلية خاصة بالمسودة المخفية' });

    return {
      centerToken,
      engDirectorToken,
      reviewerToken,
      sysAdminToken,
      engFacultyId: engFaculty!._id.toHexString(),
      csFacultyId: csFaculty!._id.toHexString(),
      engProgramId: engProgram!._id.toHexString(),
      csProgramId: csProgram!._id.toHexString(),
    };
  }

  it('enforces RBAC, cross-faculty isolation, and staged-mode denial across dashboards, reports, and audit logs', async () => {
    const ctx = await seedWorkflowScenario();

    const deniedCases = [
      {
        token: ctx.engDirectorToken,
        path: '/api/dashboards/university',
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
      {
        token: ctx.engDirectorToken,
        path: `/api/dashboards/faculties/${ctx.csFacultyId}`,
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: ctx.engDirectorToken,
        path: `/api/dashboards/faculties/${ctx.engFacultyId}?visibilityMode=staged`,
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
      {
        token: ctx.engDirectorToken,
        path: `/api/dashboards/programs/${ctx.csProgramId}`,
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: ctx.engDirectorToken,
        path: '/api/reports/submissions/excel?level=UNIVERSITY',
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: ctx.engDirectorToken,
        path: `/api/reports/submissions/pdf?facultyId=${ctx.csFacultyId}`,
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_SCOPE,
      },
      {
        token: ctx.reviewerToken,
        path: '/api/dashboards/university',
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
      {
        token: ctx.engDirectorToken,
        path: '/api/audit-logs',
        expectedStatus: 403,
        expectedCode: API_ERROR_CODES.FORBIDDEN_ROLE,
      },
    ];

    for (const testCase of deniedCases) {
      const res = await request(app)
        .get(testCase.path)
        .set('Authorization', `Bearer ${testCase.token}`);
      expect(res.status).toBe(testCase.expectedStatus);
      expect(res.body.error.code).toBe(testCase.expectedCode);
    }
  });

  it('computes 3-tier drill-down metrics, separates staged drafts, hides hidden notes, and masks assignedReviewer from directors', async () => {
    const ctx = await seedWorkflowScenario();

    const uniPublished = await request(app)
      .get('/api/dashboards/university?visibilityMode=published')
      .set('Authorization', `Bearer ${ctx.centerToken}`);
    expect(uniPublished.status).toBe(200);
    const uniData = uniPublished.body.data as UniversityDashboardDto;
    expect(uniData.summary.totalSlots).toBe(5);
    expect(uniData.summary.finallyApprovedCount).toBe(1);
    expect(uniData.summary.completionRate).toBe(20);
    expect(uniData.urgentOverdueEvents.length).toBe(1);

    const uniStaged = await request(app)
      .get('/api/dashboards/university?visibilityMode=staged')
      .set('Authorization', `Bearer ${ctx.centerToken}`);
    expect(uniStaged.status).toBe(200);
    expect((uniStaged.body.data as UniversityDashboardDto).summary.totalSlots).toBe(1);

    const facultyRes = await request(app)
      .get(`/api/dashboards/faculties/${ctx.engFacultyId}`)
      .set('Authorization', `Bearer ${ctx.engDirectorToken}`);
    expect(facultyRes.status).toBe(200);
    const facultyData = facultyRes.body.data as FacultyDashboardDto;
    expect(facultyData.combinedSummary.finallyApprovedCount).toBe(1);
    expect(facultyData.programComparison.length).toBeGreaterThanOrEqual(2);
    expect(
      facultyData.recentNotes.some((n) =>
        n.contentAr?.includes('المسودة المخفية'),
      ),
    ).toBe(false);

    const centerProgRes = await request(app)
      .get(`/api/dashboards/programs/${ctx.engProgramId}`)
      .set('Authorization', `Bearer ${ctx.centerToken}`);
    expect(centerProgRes.status).toBe(200);
    const centerProg = centerProgRes.body.data as ProgramDashboardDto;
    expect(centerProg.readinessScore).toBe(100);
    expect(centerProg.documentMatrix[0]?.assignedReviewer).not.toBeNull();

    const directorProgRes = await request(app)
      .get(`/api/dashboards/programs/${ctx.engProgramId}`)
      .set('Authorization', `Bearer ${ctx.engDirectorToken}`);
    expect(directorProgRes.status).toBe(200);
    const directorProg = directorProgRes.body.data as ProgramDashboardDto;
    expect(directorProg.readinessScore).toBe(100);
    expect(directorProg.documentMatrix[0]?.assignedReviewer).toBeNull();
  });

  it('generates RTL Excel (.xlsx) and Cairo PDF (.pdf) submission reports within <10s', async () => {
    const ctx = await seedWorkflowScenario();

    const excelRes = await request(app)
      .get('/api/reports/submissions/excel?documentCategoryAr=%D8%A7%D9%84%D8%AF%D8%B1%D8%A7%D8%B3%D8%A9%20%D8%A7%D9%84%D8%B0%D8%A7%D8%AA%D9%8A%D8%A9')
      .set('Authorization', `Bearer ${ctx.centerToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(excelRes.status).toBe(200);
    expect(excelRes.headers['content-type']).toContain('spreadsheetml.sheet');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(excelRes.body as unknown as ArrayBuffer);
    const sheet = workbook.getWorksheet('تقرير التسليمات');
    expect(sheet).toBeDefined();
    expect(sheet!.views[0]?.rightToLeft).toBe(true);

    const startMs = Date.now();
    const pdfRes = await request(app)
      .get('/api/reports/submissions/pdf?level=FACULTY')
      .set('Authorization', `Bearer ${ctx.engDirectorToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    const elapsedMs = Date.now() - startMs;

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe(
      '%PDF-',
    );
    expect(elapsedMs).toBeLessThan(10_000);
  }, 20_000);

  it('exposes read-only searchable and exportable Audit Trail with zero mutating routes', async () => {
    const ctx = await seedWorkflowScenario();

    const listRes = await request(app)
      .get(
        `/api/audit-logs?actorJobTitleAr=${encodeURIComponent(USER_JOB_TITLES_AR.CENTER_DIRECTOR)}&actorSearch=center`,
      )
      .set('Authorization', `Bearer ${ctx.sysAdminToken}`);
    expect(listRes.status).toBe(200);
    const items = listRes.body.data as AuditLogDto[];
    expect(items.length).toBeGreaterThan(0);
    expect(
      items.every(
        (item) => item.actorJobTitleAr === USER_JOB_TITLES_AR.CENTER_DIRECTOR,
      ),
    ).toBe(true);

    // Owner decision 2026-12-01: the audit trail (list + exports) belongs
    // to the System Admin ONLY — the Centre Director is now forbidden.
    const centerListRes = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${ctx.centerToken}`);
    expect(centerListRes.status).toBe(403);

    const centerExportRes = await request(app)
      .get('/api/audit-logs/export/pdf')
      .set('Authorization', `Bearer ${ctx.centerToken}`);
    expect(centerExportRes.status).toBe(403);

    const exportPdfRes = await request(app)
      .get('/api/audit-logs/export/pdf')
      .set('Authorization', `Bearer ${ctx.sysAdminToken}`)
      .buffer(true)
      .parse(binaryResponseParser);
    expect(exportPdfRes.status).toBe(200);
    expect((exportPdfRes.body as Buffer).subarray(0, 5).toString('utf8')).toBe(
      '%PDF-',
    );

    const patchRes = await request(app)
      .patch(`/api/audit-logs/${items[0]!.id}`)
      .set('Authorization', `Bearer ${ctx.sysAdminToken}`)
      .send({ summaryAr: 'محاولة تعديل' });
    expect(patchRes.status).toBe(404);

    const deleteRes = await request(app)
      .delete(`/api/audit-logs/${items[0]!.id}`)
      .set('Authorization', `Bearer ${ctx.sysAdminToken}`);
    expect(deleteRes.status).toBe(404);
  });
});
