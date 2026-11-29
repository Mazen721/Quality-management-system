import { describe, expect, it } from 'vitest';
import {
  API_ERROR_CODES,
  SUBMISSION_STATUSES,
  USER_JOB_TITLES_AR,
  USER_ROLES,
  getAllowedStatusActionsForActor,
  isJobTitleValidForRole,
  validateReviewerAssignmentEligibility,
  validateStatusTransition,
  validateUploadEligibility,
  type SubmissionActorContext,
  type SubmissionStateSnapshot,
} from '../index.js';

function makeActor(
  overrides: Partial<SubmissionActorContext> = {},
): SubmissionActorContext {
  return {
    role: USER_ROLES.CENTER_ADMIN,
    userId: 'user-center-1',
    facultyId: null,
    ...overrides,
  };
}

function makeSubmission(
  overrides: Partial<SubmissionStateSnapshot> = {},
): SubmissionStateSnapshot {
  return {
    status: SUBMISSION_STATUSES.UPLOADED_READY,
    facultyId: 'faculty-eng',
    assignedReviewerId: null,
    currentVersionNumber: 1,
    reviewedVersionNumber: null,
    reviewedByReviewerId: null,
    eventIsClosed: false,
    eventIsVisibleToUnits: true,
    ...overrides,
  };
}

describe('submission-state-machine & rbac', () => {
  it.each([
    [USER_ROLES.CENTER_ADMIN, USER_JOB_TITLES_AR.CENTER_DIRECTOR, true],
    [USER_ROLES.CENTER_ADMIN, USER_JOB_TITLES_AR.CENTER_DEPUTY_DIRECTOR, true],
    [USER_ROLES.CENTER_ADMIN, USER_JOB_TITLES_AR.REVIEWER, false],
    [USER_ROLES.REVIEWER, USER_JOB_TITLES_AR.REVIEWER, true],
    [USER_ROLES.REVIEWER, USER_JOB_TITLES_AR.CENTER_DIRECTOR, false],
  ])(
    'isJobTitleValidForRole(%s, %s) returns %s',
    (role, jobTitleAr, expected) => {
      expect(isJobTitleValidForRole(role, jobTitleAr)).toBe(expected);
    },
  );

  it.each([
    [SUBMISSION_STATUSES.REQUIRED, true],
    [SUBMISSION_STATUSES.UPLOADED_READY, true],
    [SUBMISSION_STATUSES.NEEDS_MODIFICATION, true],
    [SUBMISSION_STATUSES.REJECTED, true],
    [SUBMISSION_STATUSES.UNDER_REVIEW, false],
    [SUBMISSION_STATUSES.REVIEWED, false],
    [SUBMISSION_STATUSES.FINALLY_APPROVED, false],
    [SUBMISSION_STATUSES.CANCELLED, false],
  ])(
    'upload eligibility for owning faculty director when status=%s is %s',
    (status, expectedValid) => {
      const result = validateUploadEligibility({
        actor: makeActor({
          role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
          userId: 'unit-1',
          facultyId: 'faculty-eng',
        }),
        submission: makeSubmission({ status }),
      });
      expect(result.valid).toBe(expectedValid);
    },
  );

  it('denies upload outside owning faculty with FORBIDDEN_SCOPE', () => {
    const result = validateUploadEligibility({
      actor: makeActor({
        role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
        userId: 'unit-med',
        facultyId: 'faculty-med',
      }),
      submission: makeSubmission({ status: SUBMISSION_STATUSES.REQUIRED }),
    });

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errorCode).toBe(API_ERROR_CODES.FORBIDDEN_SCOPE);
    }
  });

  it('hides unpublished event mutations from unit directors and reviewers with RESOURCE_NOT_FOUND', () => {
    const unitResult = validateUploadEligibility({
      actor: makeActor({
        role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
        userId: 'unit-1',
        facultyId: 'faculty-eng',
      }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.REQUIRED,
        eventIsVisibleToUnits: false,
      }),
    });

    const reviewerResult = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.REVIEWER, userId: 'rev-1' }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.UNDER_REVIEW,
        assignedReviewerId: 'rev-1',
        eventIsVisibleToUnits: false,
      }),
      toStatus: SUBMISSION_STATUSES.REVIEWED,
    });

    expect(unitResult).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.RESOURCE_NOT_FOUND,
    });
    expect(reviewerResult).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.RESOURCE_NOT_FOUND,
    });
  });

  it('rejects any mutation on a manually closed event with STATE_CONFLICT', () => {
    const result = validateStatusTransition({
      actor: makeActor(),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.REVIEWED,
        reviewedVersionNumber: 1,
        reviewedByReviewerId: 'rev-1',
        eventIsClosed: true,
      }),
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });

    expect(result).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.STATE_CONFLICT,
    });
  });

  it.each([
    [
      SUBMISSION_STATUSES.UPLOADED_READY,
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
      USER_ROLES.CENTER_ADMIN,
      '',
      false,
      API_ERROR_CODES.VALIDATION_ERROR,
    ],
    [
      SUBMISSION_STATUSES.UPLOADED_READY,
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
      USER_ROLES.CENTER_ADMIN,
      'مستند ناقص التوقيع',
      true,
      undefined,
    ],
    [
      SUBMISSION_STATUSES.UPLOADED_READY,
      SUBMISSION_STATUSES.REJECTED,
      USER_ROLES.CENTER_ADMIN,
      'لا يطابق النموذج المعتمد',
      true,
      undefined,
    ],
    [
      SUBMISSION_STATUSES.REVIEWED,
      SUBMISSION_STATUSES.CANCELLED,
      USER_ROLES.CENTER_ADMIN,
      'تم دمج المتطلب مع حدث آخر',
      true,
      undefined,
    ],
    [
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
      SUBMISSION_STATUSES.CANCELLED,
      USER_ROLES.CENTER_ADMIN,
      'تم إعفاء الوحدة من هذا الطلب',
      true,
      undefined,
    ],
    [
      SUBMISSION_STATUSES.REJECTED,
      SUBMISSION_STATUSES.CANCELLED,
      USER_ROLES.CENTER_ADMIN,
      'تم إلغاء الطلب إدارياً',
      true,
      undefined,
    ],
  ])(
    'transition %s -> %s by %s enforces mandatory Arabic notes',
    (fromStatus, toStatus, role, noteAr, expectedValid, expectedError) => {
      const result = validateStatusTransition({
        actor: makeActor({ role }),
        submission: makeSubmission({
          status: fromStatus,
          reviewedVersionNumber: 1,
          reviewedByReviewerId: 'rev-1',
        }),
        toStatus,
        noteAr,
      });

      expect(result.valid).toBe(expectedValid);
      if (!result.valid && expectedError) {
        expect(result.errorCode).toBe(expectedError);
      }
    },
  );

  it('forbids CENTER_ADMIN from granting FINALLY_APPROVED without prior REVIEWED on current version', () => {
    const directAttempt = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.UPLOADED_READY,
      }),
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });

    const staleReviewAttempt = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.REVIEWED,
        currentVersionNumber: 2,
        reviewedVersionNumber: 1,
        reviewedByReviewerId: 'rev-1',
      }),
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });

    const validApproval = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.REVIEWED,
        currentVersionNumber: 2,
        reviewedVersionNumber: 2,
        reviewedByReviewerId: 'rev-1',
      }),
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });

    expect(directAttempt).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.INVALID_STATE_TRANSITION,
    });
    expect(staleReviewAttempt).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.INVALID_STATE_TRANSITION,
    });
    expect(validApproval.valid).toBe(true);
  });

  it('bars REVIEWER from granting FINALLY_APPROVED and blocks CENTER_ADMIN from marking REVIEWED', () => {
    const reviewerFinalAttempt = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.REVIEWER, userId: 'rev-1' }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.REVIEWED,
        assignedReviewerId: 'rev-1',
        reviewedVersionNumber: 1,
        reviewedByReviewerId: 'rev-1',
      }),
      toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    });

    const centerReviewedAttempt = validateStatusTransition({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.UNDER_REVIEW,
        assignedReviewerId: 'rev-1',
      }),
      toStatus: SUBMISSION_STATUSES.REVIEWED,
    });

    expect(reviewerFinalAttempt).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.FORBIDDEN_ROLE,
    });
    expect(centerReviewedAttempt).toMatchObject({
      valid: false,
      errorCode: API_ERROR_CODES.FORBIDDEN_ROLE,
    });
  });

  it('enforces CANCELLED restoration target based on currentVersionNumber (0 -> REQUIRED, >=1 -> UPLOADED_READY)', () => {
    const zeroVersionWrongTarget = validateStatusTransition({
      actor: makeActor(),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.CANCELLED,
        currentVersionNumber: 0,
      }),
      toStatus: SUBMISSION_STATUSES.UPLOADED_READY,
      noteAr: 'استعادة الطلب للوحدة',
    });

    const zeroVersionValid = validateStatusTransition({
      actor: makeActor(),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.CANCELLED,
        currentVersionNumber: 0,
      }),
      toStatus: SUBMISSION_STATUSES.REQUIRED,
      noteAr: 'استعادة الطلب للوحدة',
    });

    const withVersionValid = validateStatusTransition({
      actor: makeActor(),
      submission: makeSubmission({
        status: SUBMISSION_STATUSES.CANCELLED,
        currentVersionNumber: 2,
      }),
      toStatus: SUBMISSION_STATUSES.UPLOADED_READY,
      noteAr: 'استعادة الطلب مع الإبقاء على الإصدارات',
    });

    expect(zeroVersionWrongTarget.valid).toBe(false);
    expect(zeroVersionValid).toMatchObject({ valid: true, isRecovery: true });
    expect(withVersionValid).toMatchObject({ valid: true, isRecovery: true });
  });

  it('allows reviewer routing only in UPLOADED_READY or UNDER_REVIEW for CENTER_ADMIN', () => {
    const readyResult = validateReviewerAssignmentEligibility({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({ status: SUBMISSION_STATUSES.UPLOADED_READY }),
    });
    const reviewedResult = validateReviewerAssignmentEligibility({
      actor: makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      submission: makeSubmission({ status: SUBMISSION_STATUSES.REVIEWED }),
    });

    expect(readyResult.valid).toBe(true);
    expect(reviewedResult.valid).toBe(false);
  });

  it('computes exact allowed UI actions for assigned REVIEWER vs CENTER_ADMIN', () => {
    const underReview = makeSubmission({
      status: SUBMISSION_STATUSES.UNDER_REVIEW,
      assignedReviewerId: 'rev-1',
    });

    const reviewerActions = getAllowedStatusActionsForActor(
      makeActor({ role: USER_ROLES.REVIEWER, userId: 'rev-1' }),
      underReview,
    ).map((action) => action.toStatus);

    const centerActions = getAllowedStatusActionsForActor(
      makeActor({ role: USER_ROLES.CENTER_ADMIN }),
      underReview,
    ).map((action) => action.toStatus);

    expect(reviewerActions).toEqual([
      SUBMISSION_STATUSES.REVIEWED,
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
      SUBMISSION_STATUSES.REJECTED,
      SUBMISSION_STATUSES.CANCELLED,
    ]);
    expect(centerActions).toEqual([
      SUBMISSION_STATUSES.NEEDS_MODIFICATION,
      SUBMISSION_STATUSES.REJECTED,
      SUBMISSION_STATUSES.CANCELLED,
    ]);
  });
});
