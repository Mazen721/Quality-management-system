import { SUBMISSION_STATUS_LABELS_AR } from '../constants/arabic-labels.js';
import { API_ERROR_CODES, type ApiErrorCode } from '../constants/error-codes.js';
import {
  SUBMISSION_STATUSES,
  USER_ROLES,
  type SubmissionStatus,
  type UserRole,
} from '../enums/index.js';

export interface SubmissionActorContext {
  role: UserRole;
  userId: string;
  facultyId?: string | null;
}

export interface SubmissionStateSnapshot {
  status: SubmissionStatus;
  facultyId: string;
  assignedReviewerId: string | null;
  currentVersionNumber: number;
  reviewedVersionNumber: number | null;
  reviewedByReviewerId: string | null;
  eventIsClosed: boolean;
  eventIsVisibleToUnits: boolean;
}

export interface TransitionRule {
  fromStatus: SubmissionStatus;
  toStatus: SubmissionStatus;
  allowedRoles: readonly UserRole[];
  requiresMandatoryNote: boolean;
  isRecovery?: boolean;
}

export interface TransitionValidationSuccess {
  valid: true;
  requiresMandatoryNote: boolean;
  isRecovery: boolean;
}

export interface TransitionValidationFailure {
  valid: false;
  errorCode: ApiErrorCode;
  messageAr: string;
}

export type TransitionValidationResult =
  | TransitionValidationSuccess
  | TransitionValidationFailure;

export interface AllowedStatusAction {
  toStatus: SubmissionStatus;
  labelAr: string;
  requiresMandatoryNote: boolean;
  isRecovery: boolean;
}

const UPLOADABLE_STATUSES: readonly SubmissionStatus[] = [
  SUBMISSION_STATUSES.REQUIRED,
  SUBMISSION_STATUSES.UPLOADED_READY,
  SUBMISSION_STATUSES.NEEDS_MODIFICATION,
  SUBMISSION_STATUSES.REJECTED,
];

const ROUTABLE_STATUSES: readonly SubmissionStatus[] = [
  SUBMISSION_STATUSES.UPLOADED_READY,
  SUBMISSION_STATUSES.UNDER_REVIEW,
];

/**
 * Pure status-change rules executed via `PATCH /api/submissions/:id/status`.
 * Version uploads (`-> UPLOADED_READY`) and reviewer routing (`-> UNDER_REVIEW`)
 * have dedicated precondition validators below because they require file/reviewer inputs.
 */
const STATUS_TRANSITION_RULES: readonly TransitionRule[] = [
  {
    fromStatus: SUBMISSION_STATUSES.REQUIRED,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UPLOADED_READY,
    toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UPLOADED_READY,
    toStatus: SUBMISSION_STATUSES.REJECTED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UPLOADED_READY,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    toStatus: SUBMISSION_STATUSES.REVIEWED,
    allowedRoles: [USER_ROLES.REVIEWER],
    requiresMandatoryNote: false,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    allowedRoles: [USER_ROLES.REVIEWER, USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    toStatus: SUBMISSION_STATUSES.REJECTED,
    allowedRoles: [USER_ROLES.REVIEWER, USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.UNDER_REVIEW,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.REVIEWER, USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.REVIEWED,
    toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: false,
  },
  {
    fromStatus: SUBMISSION_STATUSES.REVIEWED,
    toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.REVIEWED,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.REJECTED,
    toStatus: SUBMISSION_STATUSES.CANCELLED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.FINALLY_APPROVED,
    toStatus: SUBMISSION_STATUSES.NEEDS_MODIFICATION,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
    isRecovery: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.CANCELLED,
    toStatus: SUBMISSION_STATUSES.REQUIRED,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
    isRecovery: true,
  },
  {
    fromStatus: SUBMISSION_STATUSES.CANCELLED,
    toStatus: SUBMISSION_STATUSES.UPLOADED_READY,
    allowedRoles: [USER_ROLES.CENTER_ADMIN],
    requiresMandatoryNote: true,
    isRecovery: true,
  },
];

function fail(
  errorCode: ApiErrorCode,
  messageAr: string,
): TransitionValidationFailure {
  return { valid: false, errorCode, messageAr };
}

function checkEventAndActorAccess(
  actor: SubmissionActorContext,
  submission: SubmissionStateSnapshot,
): TransitionValidationFailure | null {
  if (
    actor.role !== USER_ROLES.CENTER_ADMIN &&
    !submission.eventIsVisibleToUnits
  ) {
    return fail(
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      'الحدث المطلوب غير موجود أو غير متاح حالياً.',
    );
  }

  if (submission.eventIsClosed) {
    return fail(
      API_ERROR_CODES.STATE_CONFLICT,
      'تم إغلاق هذا الحدث من قبل إدارة المركز ولا يقبل تعديلات حالياً.',
    );
  }

  if (actor.role === USER_ROLES.SYSTEM_ADMIN) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_ROLE,
      'مسؤول النظام لا يملك صلاحية تنفيذ إجراءات سير عمل الوثائق.',
    );
  }

  if (
    actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR &&
    actor.facultyId !== submission.facultyId
  ) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_SCOPE,
      'ليس لديك صلاحية تنفيذ هذا الإجراء خارج نطاق كليتك.',
    );
  }

  if (
    actor.role === USER_ROLES.REVIEWER &&
    submission.assignedReviewerId !== actor.userId
  ) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_SCOPE,
      'ليس لديك صلاحية تنفيذ هذا الإجراء على تسليم غير مسند إليك.',
    );
  }

  return null;
}

function checkSpecialTransitionGuards(
  rule: TransitionRule,
  submission: SubmissionStateSnapshot,
): TransitionValidationFailure | null {
  if (rule.toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED) {
    const hasCurrentVersionReview =
      submission.reviewedByReviewerId !== null &&
      submission.reviewedVersionNumber !== null &&
      submission.currentVersionNumber >= 1 &&
      submission.reviewedVersionNumber === submission.currentVersionNumber;

    if (!hasCurrentVersionReview) {
      return fail(
        API_ERROR_CODES.INVALID_STATE_TRANSITION,
        'لا يمكن اعتماد الوثيقة نهائياً قبل إتمام المراجعة الفنية على الإصدار الحالي من المراجع المختص.',
      );
    }
  }

  if (submission.status === SUBMISSION_STATUSES.CANCELLED) {
    const expectedRestorationTarget =
      submission.currentVersionNumber === 0
        ? SUBMISSION_STATUSES.REQUIRED
        : SUBMISSION_STATUSES.UPLOADED_READY;

    if (rule.toStatus !== expectedRestorationTarget) {
      return fail(
        API_ERROR_CODES.INVALID_STATE_TRANSITION,
        submission.currentVersionNumber === 0
          ? 'يمكن استعادة التسليم الملغي إلى حالة «مطلوب» فقط لعدم وجود إصدارات مرفوعة.'
          : 'يمكن استعادة التسليم الملغي إلى حالة «تم الرفع / جاهز للمراجعة» لوجود إصدارات مرفوعة مسبقاً.',
      );
    }
  }

  return null;
}

export function validateStatusTransition(params: {
  actor: SubmissionActorContext;
  submission: SubmissionStateSnapshot;
  toStatus: SubmissionStatus;
  noteAr?: string | null;
}): TransitionValidationResult {
  const { actor, submission, toStatus, noteAr } = params;

  const accessError = checkEventAndActorAccess(actor, submission);
  if (accessError) {
    return accessError;
  }

  if (
    toStatus === SUBMISSION_STATUSES.FINALLY_APPROVED &&
    actor.role !== USER_ROLES.CENTER_ADMIN
  ) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_ROLE,
      'الاعتماد النهائي مقتصر حصرياً على مدير المركز أو نائبه.',
    );
  }

  const matchingRule = STATUS_TRANSITION_RULES.find(
    (rule) =>
      rule.fromStatus === submission.status && rule.toStatus === toStatus,
  );

  if (!matchingRule) {
    return fail(
      API_ERROR_CODES.INVALID_STATE_TRANSITION,
      `لا يمكن الانتقال من حالة «${SUBMISSION_STATUS_LABELS_AR[submission.status]}» إلى «${SUBMISSION_STATUS_LABELS_AR[toStatus]}».`,
    );
  }

  if (!matchingRule.allowedRoles.includes(actor.role)) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_ROLE,
      'دورك الوظيفي لا يسمح بتنفيذ هذا الانتقال في سير العمل.',
    );
  }

  const guardError = checkSpecialTransitionGuards(matchingRule, submission);
  if (guardError) {
    return guardError;
  }

  const trimmedNote = noteAr?.trim() ?? '';
  if (matchingRule.requiresMandatoryNote && trimmedNote.length < 2) {
    return fail(
      API_ERROR_CODES.VALIDATION_ERROR,
      'إدخال ملاحظة توضيحية باللغة العربية (حرفان على الأقل) إلزامي عند تنفيذ هذا الإجراء.',
    );
  }

  return {
    valid: true,
    requiresMandatoryNote: matchingRule.requiresMandatoryNote,
    isRecovery: Boolean(matchingRule.isRecovery),
  };
}

export function validateUploadEligibility(params: {
  actor: SubmissionActorContext;
  submission: SubmissionStateSnapshot;
}): TransitionValidationResult {
  const { actor, submission } = params;

  if (actor.role !== USER_ROLES.FACULTY_UNIT_DIRECTOR) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_ROLE,
      'رفع إصدارات الوثائق مقتصر على مدير وحدة الجودة بالكلية.',
    );
  }

  const accessError = checkEventAndActorAccess(actor, submission);
  if (accessError) {
    return accessError;
  }

  if (!UPLOADABLE_STATUSES.includes(submission.status)) {
    return fail(
      API_ERROR_CODES.INVALID_STATE_TRANSITION,
      `لا يمكن رفع إصدار جديد عندما تكون حالة التسليم «${SUBMISSION_STATUS_LABELS_AR[submission.status]}».`,
    );
  }

  return {
    valid: true,
    requiresMandatoryNote: false,
    isRecovery: false,
  };
}

export function validateReviewerAssignmentEligibility(params: {
  actor: SubmissionActorContext;
  submission: SubmissionStateSnapshot;
}): TransitionValidationResult {
  const { actor, submission } = params;

  if (actor.role !== USER_ROLES.CENTER_ADMIN) {
    return fail(
      API_ERROR_CODES.FORBIDDEN_ROLE,
      'توجيه التسليمات للمراجعين مقتصر على إدارة المركز.',
    );
  }

  const accessError = checkEventAndActorAccess(actor, submission);
  if (accessError) {
    return accessError;
  }

  if (!ROUTABLE_STATUSES.includes(submission.status)) {
    return fail(
      API_ERROR_CODES.INVALID_STATE_TRANSITION,
      `لا يمكن إسناد مراجع عندما تكون حالة التسليم «${SUBMISSION_STATUS_LABELS_AR[submission.status]}».`,
    );
  }

  return {
    valid: true,
    requiresMandatoryNote: false,
    isRecovery: false,
  };
}

export function getAllowedStatusActionsForActor(
  actor: SubmissionActorContext,
  submission: SubmissionStateSnapshot,
): AllowedStatusAction[] {
  if (submission.eventIsClosed) {
    return [];
  }

  return STATUS_TRANSITION_RULES.filter(
    (rule) =>
      rule.fromStatus === submission.status &&
      rule.allowedRoles.includes(actor.role),
  )
    .filter((rule) => {
      const result = validateStatusTransition({
        actor,
        submission,
        toStatus: rule.toStatus,
        noteAr: rule.requiresMandatoryNote ? 'معاينة الصلاحية' : undefined,
      });
      return result.valid;
    })
    .map((rule) => ({
      toStatus: rule.toStatus,
      labelAr: SUBMISSION_STATUS_LABELS_AR[rule.toStatus],
      requiresMandatoryNote: rule.requiresMandatoryNote,
      isRecovery: Boolean(rule.isRecovery),
    }));
}
