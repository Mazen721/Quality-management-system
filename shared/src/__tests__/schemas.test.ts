import { describe, expect, it } from 'vitest';
import {
  ALLOWED_FILE_FORMATS,
  EVENT_SCOPES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  createEventSchema,
  createUserSchema,
  dashboardVisibilityQuerySchema,
  demoLoginSchema,
  passwordPolicySchema,
  reportFilterQuerySchema,
  updateEventSchema,
  uploadVersionMetadataSchema,
  auditLogListQuerySchema,
} from '../index.js';

const SAMPLE_FACULTY_ID = '507f1f77bcf86cd799439011';
const SAMPLE_PROGRAM_ID = '507f1f77bcf86cd799439012';

describe('shared Zod schemas & Arabic error contracts', () => {
  it.each([
    ['abc1234', false], // boundary: 7 chars fails
    ['abcdefgh', false], // boundary: 8 chars without digit fails
    ['12345678', false], // boundary: 8 chars without letter fails
    ['abcd1234', true], // boundary: 8 chars with letter + digit passes
  ])('passwordPolicySchema(%s) valid=%s', (password, expectedValid) => {
    const parsed = passwordPolicySchema.safeParse(password);
    expect(parsed.success).toBe(expectedValid);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('demoLoginSchema requires only a normalized institutional email', () => {
    const parsed = demoLoginSchema.safeParse({
      email: '  Center.Dir@MNU.EDU.EG  ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe('center.dir@mnu.edu.eg');
    }
  });

  it('createUserSchema requires facultyId iff role is FACULTY_UNIT_DIRECTOR and validates jobTitleAr', () => {
    const missingFaculty = createUserSchema.safeParse({
      fullNameAr: 'د. أحمد محمد',
      email: 'director@mnu.edu.eg',
      password: 'Password1',
      role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
      jobTitleAr: USER_JOB_TITLES_AR.FACULTY_UNIT_DIRECTOR,
      facultyId: null,
    });
    expect(missingFaculty.success).toBe(false);

    const reviewerWithFaculty = createUserSchema.safeParse({
      fullNameAr: 'د. سارة علي',
      email: 'rev@mnu.edu.eg',
      password: 'Password1',
      role: USER_ROLES.REVIEWER,
      jobTitleAr: USER_JOB_TITLES_AR.REVIEWER,
      facultyId: SAMPLE_FACULTY_ID,
    });
    expect(reviewerWithFaculty.success).toBe(false);

    const deputyCenterAdmin = createUserSchema.safeParse({
      fullNameAr: 'أ.د. محمود حسن',
      email: 'deputy@mnu.edu.eg',
      password: 'Password1',
      role: USER_ROLES.CENTER_ADMIN,
      jobTitleAr: USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR,
      facultyId: null,
    });
    expect(deputyCenterAdmin.success).toBe(true);
  });

  it('createEventSchema enforces SINGLE_PROGRAM targetProgramId and 1-25 MB bounds', () => {
    const missingProgram = createEventSchema.safeParse({
      titleAr: 'اعتماد توصيف مقررات الهندسة',
      documentCategoryAr: 'توصيف المقررات',
      descriptionAr: 'يرجى رفع ملفات التوصيف المعتمدة للفصل الحالي.',
      dueDate: '2026-12-30T10:00:00.000Z',
      scope: EVENT_SCOPES.SINGLE_PROGRAM,
    });
    expect(missingProgram.success).toBe(false);

    const oversizeLimit = createEventSchema.safeParse({
      titleAr: 'اعتماد توصيف مقررات الهندسة',
      documentCategoryAr: 'توصيف المقررات',
      descriptionAr: 'يرجى رفع ملفات التوصيف المعتمدة للفصل الحالي.',
      dueDate: '2026-12-30T10:00:00.000Z',
      scope: EVENT_SCOPES.SINGLE_PROGRAM,
      targetProgramId: SAMPLE_PROGRAM_ID,
      maxFileSizeMb: 26,
    });
    expect(oversizeLimit.success).toBe(false);

    const validSingleProgram = createEventSchema.safeParse({
      titleAr: 'اعتماد توصيف مقررات الهندسة',
      documentCategoryAr: 'توصيف المقررات',
      descriptionAr: 'يرجى رفع ملفات التوصيف المعتمدة للفصل الحالي.',
      dueDate: '2026-12-30T10:00:00.000Z',
      scope: EVENT_SCOPES.SINGLE_PROGRAM,
      targetProgramId: SAMPLE_PROGRAM_ID,
      allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
      maxFileSizeMb: 1,
    });
    expect(validSingleProgram.success).toBe(true);
  });

  it('updateEventSchema preserves omitted fields as undefined without injecting defaults', () => {
    const parsed = updateEventSchema.safeParse({
      titleAr: 'عنوان محدث للحدث التجريبي',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.titleAr).toBe('عنوان محدث للحدث التجريبي');
      expect(parsed.data.priority).toBeUndefined();
      expect(parsed.data.allowedFormats).toBeUndefined();
      expect(parsed.data.maxFileSizeMb).toBeUndefined();
      expect(parsed.data.targetFacultyId).toBeUndefined();
      expect(parsed.data.targetProgramId).toBeUndefined();
    }
  });

  it('uploadVersionMetadataSchema normalizes empty note to null and rejects single-char note', () => {
    const emptyParsed = uploadVersionMetadataSchema.safeParse({
      uploadNoteAr: '   ',
    });
    expect(emptyParsed.success).toBe(true);
    if (emptyParsed.success) {
      expect(emptyParsed.data.uploadNoteAr).toBeNull();
    }

    const tooShort = uploadVersionMetadataSchema.safeParse({
      uploadNoteAr: 'أ',
    });
    expect(tooShort.success).toBe(false);

    const valid = uploadVersionMetadataSchema.safeParse({
      uploadNoteAr: 'تم التحديث وفق ملاحظات المراجع',
    });
    expect(valid.success).toBe(true);
  });

  it('validates dashboard visibilityMode, report documentCategoryAr, and audit actorJobTitleAr filters', () => {
    expect(dashboardVisibilityQuerySchema.parse({}).visibilityMode).toBe(
      'published',
    );
    expect(
      dashboardVisibilityQuerySchema.safeParse({ visibilityMode: 'staged' })
        .success,
    ).toBe(true);

    const reportParsed = reportFilterQuerySchema.safeParse({
      level: 'FACULTY',
      facultyId: SAMPLE_FACULTY_ID,
      documentCategoryAr: 'الدراسة الذاتية',
    });
    expect(reportParsed.success).toBe(true);

    const auditParsed = auditLogListQuerySchema.safeParse({
      actorJobTitleAr: USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR,
      actorSearch: 'نائب',
    });
    expect(auditParsed.success).toBe(true);
  });
});
