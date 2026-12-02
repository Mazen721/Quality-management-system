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
  ALLOWED_FILE_FORMATS,
  API_ERROR_CODES,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  SUBMISSION_STATUSES,
  type EventDetailDto,
  type SubmissionDetailDto,
  type SubmissionDto,
} from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import {
  DocumentVersionModel,
  ImmutableDocumentVersionError,
} from '../modules/submissions/document-version.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function buildMinimalPdfBuffer(tag = 'v1'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

function buildMinimalZipBuffer(
  entries: ReadonlyArray<{ name: string; content: string }>,
): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function buildMinimalDocxBuffer(): Buffer {
  return buildMinimalZipBuffer([
    { name: '[Content_Types].xml', content: '<Types/>' },
    { name: 'word/document.xml', content: '<w:document/>' },
  ]);
}

describe('Phase 4 integration: versioned uploads, storage immutability, RBAC scoping, reviewer routing, and 8-status machine', () => {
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

  async function createVisibleEngEvent(
    centerToken: string,
    overrides: Record<string, unknown> = {},
  ): Promise<EventDetailDto> {
    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const res = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث تسليم الدراسة الذاتية للهندسة',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'يرجى رفع نسخة معتمدة من ملف الدراسة الذاتية للكلية.',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.IMPORTANT,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF, ALLOWED_FILE_FORMATS.DOCX],
        maxFileSizeMb: 5,
        isVisibleToUnits: true,
        ...overrides,
      });
    expect(res.status).toBe(201);
    return res.body.data as EventDetailDto;
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qms-phase4-storage-'));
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

  it('rejects cross-faculty, unassigned-reviewer, and hidden-event access on submissions and downloads', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewer1Token = await demoSignIn('reviewer1@mnu.edu.eg');
    const reviewer2Token = await demoSignIn('reviewer2@mnu.edu.eg');
    const adminToken = await demoSignIn('admin@mnu.edu.eg');

    const reviewer1 = await UserModel.findOne({ email: 'reviewer1@mnu.edu.eg' }).orFail();

    const hiddenEvent = await createVisibleEngEvent(centerToken, {
      titleAr: 'حدث مخفي لا يظهر للوحدات',
      isVisibleToUnits: false,
    });
    const hiddenSubmissionId = hiddenEvent.submissions[0]!.id;

    // Hidden event submissions are invisible (404) to unit directors and reviewers
    const hiddenForEng = await request(app)
      .get(`/api/submissions/${hiddenSubmissionId}`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(hiddenForEng.status).toBe(404);

    const visibleEvent = await createVisibleEngEvent(centerToken);
    const submissionId = visibleEvent.submissions[0]!.id;

    // Upload v1 as Engineering unit director
    const uploadRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', buildMinimalPdfBuffer('v1'), 'study-v1.pdf')
      .field('uploadNoteAr', 'الإصدار المبدئي للمراجعة');
    expect(uploadRes.status).toBe(201);

    // Assign exclusively to Reviewer 1
    const assignRes = await request(app)
      .patch(`/api/submissions/${submissionId}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ reviewerId: reviewer1._id.toHexString() });
    expect(assignRes.status).toBe(200);

    // Medicine unit director gets 403 FORBIDDEN_SCOPE on detail, upload, download, and notes
    const medDetail = await request(app)
      .get(`/api/submissions/${submissionId}`)
      .set('Authorization', `Bearer ${medToken}`);
    expect(medDetail.status).toBe(403);
    expect(medDetail.body.error.code).toBe(API_ERROR_CODES.FORBIDDEN_SCOPE);

    const medDownload = await request(app)
      .get(`/api/submissions/${submissionId}/versions/1/download`)
      .set('Authorization', `Bearer ${medToken}`);
    expect(medDownload.status).toBe(403);

    // Unassigned Reviewer 2 gets 403 FORBIDDEN_SCOPE on detail and download
    const rev2Detail = await request(app)
      .get(`/api/submissions/${submissionId}`)
      .set('Authorization', `Bearer ${reviewer2Token}`);
    expect(rev2Detail.status).toBe(403);

    const rev2Download = await request(app)
      .get(`/api/submissions/${submissionId}/versions/1/download`)
      .set('Authorization', `Bearer ${reviewer2Token}`);
    expect(rev2Download.status).toBe(403);

    // SYSTEM_ADMIN cannot access submission workflow endpoints (403 FORBIDDEN_ROLE)
    const adminDetail = await request(app)
      .get(`/api/submissions/${submissionId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDetail.status).toBe(403);

    // Assigned Reviewer 1 can list, inspect, and download v1
    const rev1List = await request(app)
      .get('/api/submissions')
      .set('Authorization', `Bearer ${reviewer1Token}`);
    expect(rev1List.status).toBe(200);
    expect((rev1List.body.data as SubmissionDto[]).map((s) => s.id)).toEqual([
      submissionId,
    ]);

    const rev1Download = await request(app)
      .get(`/api/submissions/${submissionId}/versions/1/download`)
      .set('Authorization', `Bearer ${reviewer1Token}`);
    expect(rev1Download.status).toBe(200);
    expect(rev1Download.headers['content-type']).toContain('application/pdf');
  });

  it('preserves v1 binary on disk when v2 is uploaded, keeps the same reviewer (continuity), and blocks document_versions mutations', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const reviewer1Token = await demoSignIn('reviewer1@mnu.edu.eg');
    const reviewer1 = await UserModel.findOne({ email: 'reviewer1@mnu.edu.eg' }).orFail();

    const event = await createVisibleEngEvent(centerToken);
    const submissionId = event.submissions[0]!.id;

    const v1Bytes = buildMinimalPdfBuffer('original-v1');
    const v1Res = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', v1Bytes, 'دراسة-ذاتية-v1.pdf');
    expect(v1Res.status).toBe(201);

    await request(app)
      .patch(`/api/submissions/${submissionId}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ reviewerId: reviewer1._id.toHexString() });

    const returnRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${reviewer1Token}`)
      .send({
        toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
        noteAr: 'يرجى استكمال جدول المؤشرات في الصفحة الثالثة.',
      });
    expect(returnRes.status).toBe(200);

    // Upload v2 as valid DOCX OOXML
    const v2Bytes = buildMinimalDocxBuffer();
    const v2Res = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', v2Bytes, 'study-v2.docx')
      .field('uploadNoteAr', 'تمت إضافة جدول المؤشرات المطلوب');
    expect(v2Res.status).toBe(201);

    const v2Detail = v2Res.body.data as SubmissionDetailDto;
    // Reviewer continuity (owner decision 2026-12-02, amending FR-028): the
    // same reviewer keeps the submission automatically after a revised
    // upload — it returns to his queue as UNDER_REVIEW with no re-routing.
    expect(v2Detail.status).toBe(SUBMISSION_STATUSES.UNDER_REVIEW);
    expect(v2Detail.currentVersionNumber).toBe(2);
    expect(v2Detail.assignedReviewerId).toBe(reviewer1._id.toHexString());
    expect(v2Detail.previousReviewerId).toBe(reviewer1._id.toHexString());
    expect(v2Detail.versions.map((v) => v.versionNumber)).toEqual([2, 1]);

    // Reviewer 1 keeps access to the submission and its new version
    const rev1Access = await request(app)
      .get(`/api/submissions/${submissionId}`)
      .set('Authorization', `Bearer ${reviewer1Token}`);
    expect(rev1Access.status).toBe(200);

    // v1 remains intact on disk and downloadable by Center Admin
    const v1Download = await request(app)
      .get(`/api/submissions/${submissionId}/versions/1/download`)
      .set('Authorization', `Bearer ${centerToken}`);
    expect(v1Download.status).toBe(200);
    expect(Buffer.compare(v1Download.body as Buffer, v1Bytes)).toBe(0);

    // document_versions collection rejects update and delete operations
    await expect(
      DocumentVersionModel.updateOne(
        { submissionId },
        { $set: { originalFilename: 'tampered.pdf' } },
      ),
    ).rejects.toThrow(ImmutableDocumentVersionError);

    await expect(
      DocumentVersionModel.deleteMany({ submissionId }),
    ).rejects.toThrow(ImmutableDocumentVersionError);
  });

  it('rejects spoofed/oversized files while enforcing event allowedFormats', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const pdfOnlyEvent = await createVisibleEngEvent(centerToken, {
      allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
      maxFileSizeMb: 1,
    });
    const submissionId = pdfOnlyEvent.submissions[0]!.id;

    // Plain text spoofed as .pdf fails magic-byte check
    const spoofedRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', Buffer.from('MZ fake executable payload'), 'report.pdf');
    expect(spoofedRes.status).toBe(400);
    expect(spoofedRes.body.error.code).toBe(
      API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
    );

    // Valid DOCX fails when event only allows PDF
    const wrongFormatRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', buildMinimalDocxBuffer(), 'report.docx');
    expect(wrongFormatRes.status).toBe(400);
    expect(wrongFormatRes.body.error.code).toBe(
      API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
    );

    // Exceeding 1 MB fails size limit
    const oversizeBuf = Buffer.concat([
      buildMinimalPdfBuffer('big'),
      Buffer.alloc(1024 * 1024 + 32, 0x20),
    ]);
    const oversizeRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', oversizeBuf, 'oversize.pdf');
    expect(oversizeRes.status).toBe(400);
    expect(oversizeRes.body.error.code).toBe(
      API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
    );
  });

  it('enforces the 8-status workflow matrix, mandatory notes, Reviewer->Center approval gate, closed-event 409 lock, and Center recovery', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const deputyToken = await demoSignIn('center.deputy@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const reviewer1Token = await demoSignIn('reviewer1@mnu.edu.eg');
    const reviewer1 = await UserModel.findOne({ email: 'reviewer1@mnu.edu.eg' }).orFail();

    const event = await createVisibleEngEvent(centerToken);
    const submissionId = event.submissions[0]!.id;

    // Upload v1 -> UPLOADED_READY
    await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', buildMinimalPdfBuffer('v1'), 'report-v1.pdf');

    // Center cannot bypass REVIEWED to FINALLY_APPROVED directly (422)
    const bypassApproval = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED });
    expect(bypassApproval.status).toBe(422);
    expect(bypassApproval.body.error.code).toBe(
      API_ERROR_CODES.INVALID_STATE_TRANSITION,
    );

    // Assign Reviewer 1 -> UNDER_REVIEW
    await request(app)
      .patch(`/api/submissions/${submissionId}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ reviewerId: reviewer1._id.toHexString() });

    // Mandatory note missing on NEEDS_MODIFICATION -> 400 VALIDATION_ERROR
    const missingNoteReturn = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${reviewer1Token}`)
      .send({ toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION, noteAr: ' ' });
    expect(missingNoteReturn.status).toBe(400);
    expect(missingNoteReturn.body.error.code).toBe(
      API_ERROR_CODES.VALIDATION_ERROR,
    );

    // Reviewer cannot grant FINALLY_APPROVED -> 403 FORBIDDEN_ROLE
    const reviewerFinalAttempt = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${reviewer1Token}`)
      .send({ toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED });
    expect(reviewerFinalAttempt.status).toBe(403);
    expect(reviewerFinalAttempt.body.error.code).toBe(
      API_ERROR_CODES.FORBIDDEN_ROLE,
    );

    // Reviewer marks REVIEWED (optional note)
    const reviewedRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${reviewer1Token}`)
      .send({ toStatus: SUBMISSION_STATUSES.REVIEWED });
    expect(reviewedRes.status).toBe(200);
    expect(reviewedRes.body.data.status).toBe(SUBMISSION_STATUSES.REVIEWED);
    expect(reviewedRes.body.data.reviewedVersionNumber).toBe(1);

    // Optimistic concurrency mismatch check -> 409 STATE_CONFLICT
    const conflictRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${deputyToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
        expectedCurrentStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe(API_ERROR_CODES.STATE_CONFLICT);

    // Deputy Center Director grants FINALLY_APPROVED
    const approvedRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${deputyToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
        expectedCurrentStatus: SUBMISSION_STATUSES.REVIEWED,
      });
    expect(approvedRes.status).toBe(200);
    expect(approvedRes.body.data.status).toBe(
      SUBMISSION_STATUSES.FINALLY_APPROVED,
    );

    // Two-way conversation note succeeds while Event is open
    const noteRes = await request(app)
      .post(`/api/submissions/${submissionId}/notes`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ contentAr: 'شكراً لاعتماد الوثيقة، تم الأرشفة.' });
    expect(noteRes.status).toBe(201);

    // Close Event -> mutating recovery or conversation note returns 409 STATE_CONFLICT
    await request(app)
      .patch(`/api/events/${event.id}/closure`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isClosed: true, reasonAr: 'انتهاء دورة الاعتماد' });

    const closedRecovery = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
        noteAr: 'طلب تعديل بعد الإغلاق',
      });
    expect(closedRecovery.status).toBe(409);
    expect(closedRecovery.body.error.code).toBe(API_ERROR_CODES.STATE_CONFLICT);

    const closedNote = await request(app)
      .post(`/api/submissions/${submissionId}/notes`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ contentAr: 'ملاحظة على حدث مغلق' });
    expect(closedNote.status).toBe(409);

    // Reopen Event -> Center controlled recovery from FINALLY_APPROVED -> NEEDS_MODIFICATION works
    await request(app)
      .patch(`/api/events/${event.id}/closure`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isClosed: false });

    const recoveryRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
        noteAr: 'إعادة فتح التسليم لتحديث مرفق الاعتماد.',
      });
    expect(recoveryRes.status).toBe(200);
    expect(recoveryRes.body.data.status).toBe(
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    );

    // Center can cancel open NEEDS_MODIFICATION and restore to UPLOADED_READY (since v1 exists)
    const cancelRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.CANCELLED,
        noteAr: 'إلغاء مؤقت لحين توحيد النماذج.',
      });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe(SUBMISSION_STATUSES.CANCELLED);

    const invalidRestore = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.REQUIRED,
        noteAr: 'استعادة خاطئة لحالة مطلوب رغم وجود إصدار.',
      });
    expect(invalidRestore.status).toBe(422);

    const validRestore = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        toStatus: SUBMISSION_STATUSES.UPLOADED_READY,
        noteAr: 'استعادة التسليم إلى جاهز للمراجعة.',
      });
    expect(validRestore.status).toBe(200);
    expect(validRestore.body.data.status).toBe(
      SUBMISSION_STATUSES.UPLOADED_READY,
    );
  });

  it('filters the submissions list by a comma-separated statuses group', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');

    const event = await createVisibleEngEvent(centerToken);
    const submissionId = event.submissions[0]!.id;

    // Fresh submission is REQUIRED: it matches a group containing REQUIRED…
    const groupHit = await request(app)
      .get('/api/submissions?statuses=REQUIRED,UPLOADED_READY')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(groupHit.status).toBe(200);
    expect(
      (groupHit.body.data as SubmissionDto[]).map((s) => s.id),
    ).toContain(submissionId);

    // …but not the in-progress group the dashboard KPI cards link to.
    const groupMiss = await request(app)
      .get('/api/submissions?statuses=UPLOADED_READY,UNDER_REVIEW,REVIEWED')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(groupMiss.status).toBe(200);
    expect(
      (groupMiss.body.data as SubmissionDto[]).map((s) => s.id),
    ).not.toContain(submissionId);

    // After upload the submission moves into the in-progress group.
    const uploadRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engToken}`)
      .attach('file', buildMinimalPdfBuffer('v1'), 'study-v1.pdf')
      .field('uploadNoteAr', 'الإصدار المبدئي للمراجعة');
    expect(uploadRes.status).toBe(201);

    const inProgress = await request(app)
      .get('/api/submissions?statuses=UPLOADED_READY,UNDER_REVIEW,REVIEWED')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(inProgress.status).toBe(200);
    const inProgressItems = inProgress.body.data as SubmissionDto[];
    expect(inProgressItems.map((s) => s.id)).toContain(submissionId);
    expect(
      inProgressItems.every(
        (s) =>
          s.status === SUBMISSION_STATUSES.UPLOADED_READY ||
          s.status === SUBMISSION_STATUSES.UNDER_REVIEW ||
          s.status === SUBMISSION_STATUSES.REVIEWED,
      ),
    ).toBe(true);

    // The single-status filter keeps working unchanged.
    const single = await request(app)
      .get('/api/submissions?status=UPLOADED_READY')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(single.status).toBe(200);
    expect((single.body.data as SubmissionDto[]).map((s) => s.id)).toContain(
      submissionId,
    );

    // Unknown status values in the group are rejected as a bad query.
    const invalid = await request(app)
      .get('/api/submissions?statuses=UPLOADED_READY,NOPE')
      .set('Authorization', `Bearer ${centerToken}`);
    expect(invalid.status).toBe(400);
  });
});
