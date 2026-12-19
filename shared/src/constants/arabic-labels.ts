import {
  ALLOWED_FILE_FORMATS,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  NOTIFICATION_TYPES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_STATUSES,
  SUBMISSION_TARGET_TYPES,
  USER_ROLES,
  type AllowedFileFormat,
  type EventPriority,
  type EventScope,
  type NotificationType,
  type PolymorphicEntityType,
  type SubmissionStatus,
  type SubmissionTargetType,
  type UserRole,
} from '../enums/index.js';

export const USER_ROLE_LABELS_AR: Record<UserRole, string> = {
  [USER_ROLES.SYSTEM_ADMIN]: 'مسؤول النظام',
  [USER_ROLES.CENTER_ADMIN]: 'إدارة المركز',
  [USER_ROLES.FACULTY_UNIT_DIRECTOR]: 'مدير وحدة الجودة بالكلية',
  [USER_ROLES.REVIEWER]: 'المراجع',
};

export const EVENT_PRIORITY_LABELS_AR: Record<EventPriority, string> = {
  [EVENT_PRIORITIES.NORMAL]: 'عادي',
  [EVENT_PRIORITIES.IMPORTANT]: 'مهم',
  [EVENT_PRIORITIES.URGENT]: 'عاجل',
};

export const EVENT_SCOPE_LABELS_AR: Record<EventScope, string> = {
  [EVENT_SCOPES.UNIVERSITY_ALL_FACULTIES]: 'مستوى الجامعة (جميع الكليات)',
  [EVENT_SCOPES.SINGLE_FACULTY]: 'كلية بعينها',
  [EVENT_SCOPES.SINGLE_PROGRAM]: 'برنامج بعينه',
  [EVENT_SCOPES.ALL_PROGRAMS]: 'جميع البرامج',
};

export const SUBMISSION_TARGET_TYPE_LABELS_AR: Record<
  SubmissionTargetType,
  string
> = {
  [SUBMISSION_TARGET_TYPES.FACULTY]: 'مستوى الكلية',
  [SUBMISSION_TARGET_TYPES.PROGRAM]: 'مستوى البرنامج',
};

export const ALLOWED_FILE_FORMAT_LABELS: Record<AllowedFileFormat, string> = {
  [ALLOWED_FILE_FORMATS.PDF]: 'PDF',
  [ALLOWED_FILE_FORMATS.DOCX]: 'DOCX',
  [ALLOWED_FILE_FORMATS.XLSX]: 'XLSX',
};

export const DOCUMENT_CATEGORY_PRESETS_AR = [
  'الدراسة الذاتية',
  'تقرير البرنامج',
  'توصيف المقررات',
  'تقرير المقررات',
  'خطة التحسين',
  'تقرير المراجعة الداخلية',
  'دليل الجودة والاعتماد',
] as const;

export const SUBMISSION_STATUS_LABELS_AR: Record<SubmissionStatus, string> = {
  [SUBMISSION_STATUSES.REQUIRED]: 'مطلوب',
  [SUBMISSION_STATUSES.UPLOADED_READY]: 'تم الرفع / جاهز للمراجعة',
  [SUBMISSION_STATUSES.UNDER_REVIEW]: 'تحت المراجعة',
  [SUBMISSION_STATUSES.REVIEWED]: 'تمت المراجعة',
  [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: 'بحاجة لتعديل',
  [SUBMISSION_STATUSES.REJECTED]: 'مرفوض',
  [SUBMISSION_STATUSES.CANCELLED]: 'ملغي',
  [SUBMISSION_STATUSES.FINALLY_APPROVED]: 'معتمد نهائياً',
};

export type DesignBadgeTokenKey =
  | 'draft'
  | 'pending_review'
  | 'in_audit'
  | 'changes_requested'
  | 'pending_approval'
  | 'approved'
  | 'published'
  | 'review_due'
  | 'rejected'
  | 'archived';

export interface StatusBadgeTokenSpec {
  tokenKey: DesignBadgeTokenKey;
  labelAr: string;
  backgroundColor: string;
  textColor: string;
  borderColor: string;
  dotColor: string;
  dashedBorder?: boolean;
}

export const DESIGN_BADGE_TOKENS: Record<
  DesignBadgeTokenKey,
  Omit<StatusBadgeTokenSpec, 'labelAr'>
> = {
  draft: {
    tokenKey: 'draft',
    backgroundColor: '#f1f5f9',
    textColor: '#334155',
    borderColor: '#cbd5e1',
    dotColor: '#64748b',
  },
  pending_review: {
    tokenKey: 'pending_review',
    backgroundColor: '#fcf6e3',
    textColor: '#78350f',
    borderColor: '#e6c65c',
    dotColor: '#c9a227',
  },
  in_audit: {
    tokenKey: 'in_audit',
    backgroundColor: '#eaf0f6',
    textColor: '#122f4a',
    borderColor: '#93badc',
    dotColor: '#1d4568',
  },
  changes_requested: {
    tokenKey: 'changes_requested',
    backgroundColor: '#ffedd5',
    textColor: '#9a3412',
    borderColor: '#fdba74',
    dotColor: '#ea580c',
  },
  pending_approval: {
    tokenKey: 'pending_approval',
    backgroundColor: '#fef3c7',
    textColor: '#0c2236',
    borderColor: '#c9a227',
    dotColor: '#c9a227',
  },
  approved: {
    tokenKey: 'approved',
    backgroundColor: '#dcfce7',
    textColor: '#14532d',
    borderColor: '#86efac',
    dotColor: '#16a34a',
  },
  published: {
    tokenKey: 'published',
    backgroundColor: '#122f4a',
    textColor: '#e6c65c',
    borderColor: '#122f4a',
    dotColor: '#e6c65c',
  },
  review_due: {
    tokenKey: 'review_due',
    backgroundColor: '#ffe4e6',
    textColor: '#881337',
    borderColor: '#fda4af',
    dotColor: '#e11d48',
  },
  rejected: {
    tokenKey: 'rejected',
    backgroundColor: '#fee2e2',
    textColor: '#7f1d1d',
    borderColor: '#fca5a5',
    dotColor: '#dc2626',
  },
  archived: {
    tokenKey: 'archived',
    backgroundColor: '#f8fafc',
    textColor: '#475569',
    borderColor: '#cbd5e1',
    dotColor: '#94a3b8',
    dashedBorder: true,
  },
};

export const SUBMISSION_STATUS_BADGE_MAP: Record<
  SubmissionStatus,
  StatusBadgeTokenSpec
> = {
  [SUBMISSION_STATUSES.REQUIRED]: {
    ...DESIGN_BADGE_TOKENS.draft,
    labelAr: SUBMISSION_STATUS_LABELS_AR.REQUIRED,
  },
  [SUBMISSION_STATUSES.UPLOADED_READY]: {
    ...DESIGN_BADGE_TOKENS.pending_review,
    labelAr: SUBMISSION_STATUS_LABELS_AR.UPLOADED_READY,
  },
  [SUBMISSION_STATUSES.UNDER_REVIEW]: {
    ...DESIGN_BADGE_TOKENS.in_audit,
    labelAr: SUBMISSION_STATUS_LABELS_AR.UNDER_REVIEW,
  },
  [SUBMISSION_STATUSES.REVIEWED]: {
    ...DESIGN_BADGE_TOKENS.pending_approval,
    labelAr: SUBMISSION_STATUS_LABELS_AR.REVIEWED,
  },
  [SUBMISSION_STATUSES.NEEDS_MODIFICATION]: {
    ...DESIGN_BADGE_TOKENS.changes_requested,
    labelAr: SUBMISSION_STATUS_LABELS_AR.NEEDS_MODIFICATION,
  },
  [SUBMISSION_STATUSES.REJECTED]: {
    ...DESIGN_BADGE_TOKENS.rejected,
    labelAr: SUBMISSION_STATUS_LABELS_AR.REJECTED,
  },
  [SUBMISSION_STATUSES.CANCELLED]: {
    ...DESIGN_BADGE_TOKENS.archived,
    labelAr: SUBMISSION_STATUS_LABELS_AR.CANCELLED,
  },
  [SUBMISSION_STATUSES.FINALLY_APPROVED]: {
    ...DESIGN_BADGE_TOKENS.published,
    labelAr: SUBMISSION_STATUS_LABELS_AR.FINALLY_APPROVED,
  },
};

export const OVERDUE_BADGE_SPEC: StatusBadgeTokenSpec = {
  ...DESIGN_BADGE_TOKENS.review_due,
  labelAr: 'متأخر',
};

export function resolveSubmissionStatusBadge(
  status: SubmissionStatus,
  isOverdue = false,
): StatusBadgeTokenSpec {
  if (
    isOverdue &&
    status === SUBMISSION_STATUSES.REQUIRED
  ) {
    return {
      ...DESIGN_BADGE_TOKENS.review_due,
      labelAr: SUBMISSION_STATUS_LABELS_AR.REQUIRED,
    };
  }
  return SUBMISSION_STATUS_BADGE_MAP[status];
}

export const POLYMORPHIC_ENTITY_LABELS_AR: Record<
  PolymorphicEntityType,
  string
> = {
  [POLYMORPHIC_ENTITY_TYPES.AUTH]: 'المصادقة والجلسات',
  [POLYMORPHIC_ENTITY_TYPES.USER]: 'مستخدم',
  [POLYMORPHIC_ENTITY_TYPES.FACULTY]: 'كلية',
  [POLYMORPHIC_ENTITY_TYPES.PROGRAM]: 'برنامج أكاديمي',
  [POLYMORPHIC_ENTITY_TYPES.EVENT]: 'حدث رفع وثيقة',
  [POLYMORPHIC_ENTITY_TYPES.SUBMISSION]: 'تسليم مستهدف',
  [POLYMORPHIC_ENTITY_TYPES.DOCUMENT_VERSION]: 'إصدار وثيقة',
  [POLYMORPHIC_ENTITY_TYPES.SUBMISSION_NOTE]: 'ملاحظة متابعة',
  [POLYMORPHIC_ENTITY_TYPES.ACCREDITATION_STANDARD]: 'معيار اعتماد',
  [POLYMORPHIC_ENTITY_TYPES.FIELD_VISIT]: 'زيارة ميدانية',
  [POLYMORPHIC_ENTITY_TYPES.ACCREDITATION_REPORT]: 'تقرير اعتماد',
  [POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT]: 'بند في ملف الكلية',
  [POLYMORPHIC_ENTITY_TYPES.CHECKLIST_ITEM]: 'تعريف بند في ملف الكلية',
  [POLYMORPHIC_ENTITY_TYPES.TRAINING_COURSE]: 'دورة تدريبية',
};

export const NOTIFICATION_TYPE_LABELS_AR: Record<NotificationType, string> = {
  [NOTIFICATION_TYPES.EVENT_PUBLISHED]: 'نشر حدث جديد',
  [NOTIFICATION_TYPES.VERSION_UPLOADED]: 'رفع إصدار وثيقة',
  [NOTIFICATION_TYPES.REVIEWER_ASSIGNED]: 'إسناد للمراجعة',
  [NOTIFICATION_TYPES.STATUS_CHANGED]: 'تحديث حالة التسليم',
  [NOTIFICATION_TYPES.NOTE_ADDED]: 'ملاحظة جديدة',
  [NOTIFICATION_TYPES.FINAL_APPROVED]: 'اعتماد نهائي',
  [NOTIFICATION_TYPES.EVENT_CLOSURE_CHANGED]: 'تغيير حالة إغلاق الحدث',
  [NOTIFICATION_TYPES.REVIEWER_DEACTIVATED_ALERT]: 'تنبيه إعادة توجيه مراجع',
  [NOTIFICATION_TYPES.TRAINING_COURSE_PUBLISHED]: 'إعلان دورة تدريبية',
  [NOTIFICATION_TYPES.CHECKLIST_MODIFICATION_REQUESTED]: 'طلب تعديل بند',
  [NOTIFICATION_TYPES.CHECKLIST_SLOT_APPROVED]: 'اعتماد بند',
  [NOTIFICATION_TYPES.CHECKLIST_ITEMS_CHANGED]: 'تعديل بنود ملف الكلية',
  [NOTIFICATION_TYPES.CHECKLIST_DEADLINE_CHANGED]: 'تعديل موعد نهائي لبند',
  [NOTIFICATION_TYPES.CHECKLIST_DEADLINE_REMINDER]: 'تذكير بموعد نهائي لبند',
};

export const EVENT_VISIBILITY_LABELS_AR = {
  VISIBLE: 'ظاهر',
  HIDDEN: 'غير ظاهر',
} as const;

export const EVENT_CLOSURE_LABELS_AR = {
  OPEN: 'مفتوح',
  CLOSED: 'مغلق',
} as const;

export const INACTIVE_REVIEWER_ALERT_LABEL_AR =
  'مراجع غير نشط — يتطلب إعادة التوجيه';

export const ALLOWED_MAX_FILE_SIZE_MB = 25;
export const MIN_FILE_SIZE_MB = 1;
