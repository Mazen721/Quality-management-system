import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_VALUES,
  USER_ROLES,
  isJobTitleValidForRole,
  type UserJobTitleAr,
  type UserRole,
} from '@qms/shared';
import { attachPreDeleteReferenceGuard } from '../../utils/reference-guard.js';

const userSchema = new Schema(
  {
    fullNameAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLE_VALUES,
    },
    jobTitleAr: {
      type: String,
      required: true,
      enum: USER_JOB_TITLE_AR_VALUES,
    },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      default: null,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
    },
    refreshTokenHash: {
      type: String,
      select: false,
      default: null,
    },
    // One entry per signed-in device/browser ("session family"). Refresh
    // rotation and reuse revocation act on a single family, so a second
    // device — or several people sharing one demo account — never kicks
    // the others out. `previousHash` stays acceptable for a short grace
    // window so two tabs refreshing at the same moment both succeed.
    refreshSessions: {
      type: [
        new Schema(
          {
            sessionId: { type: String, required: true },
            currentHash: { type: String, required: true },
            previousHash: { type: String, default: null },
            previousValidUntil: { type: Date, default: null },
            expiresAt: { type: Date, required: true },
            lastUsedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      select: false,
      default: [],
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'users',
    timestamps: true,
  },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ isActive: -1, createdAt: -1 });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ facultyId: 1, role: 1, isActive: 1 });

userSchema.pre('validate', function () {
  const role = this.role as UserRole;
  const jobTitleAr = this.jobTitleAr as UserJobTitleAr;
  const isDirector = role === USER_ROLES.FACULTY_UNIT_DIRECTOR;
  const hasFaculty = this.facultyId !== null && this.facultyId !== undefined;

  if (isDirector !== hasFaculty) {
    this.invalidate(
      'facultyId',
      isDirector
        ? 'يجب تعيين كلية نشطة لحساب مدير وحدة الجودة بالكلية.'
        : 'لا يجوز ربط هذا الدور الوظيفي بكلية محددة.',
    );
  }

  if (role && jobTitleAr && !isJobTitleValidForRole(role, jobTitleAr)) {
    this.invalidate(
      'jobTitleAr',
      'المسمى الوظيفي لا يتوافق مع الدور الوظيفي المختار.',
    );
  }
});

attachPreDeleteReferenceGuard(
  userSchema,
  [
    {
      collection: 'submissions',
      buildFilter: (ids) => ({
        $or: [
          { assignedReviewerId: { $in: ids } },
          { previousReviewerId: { $in: ids } },
          { reviewedByReviewerId: { $in: ids } },
          { finallyApprovedById: { $in: ids } },
        ],
      }),
    },
    {
      collection: 'document_versions',
      buildFilter: (ids) => ({ uploadedById: { $in: ids } }),
    },
    {
      collection: 'submission_notes',
      buildFilter: (ids) => ({ authorId: { $in: ids } }),
    },
    {
      collection: 'events',
      buildFilter: (ids) => ({
        $or: [{ createdById: { $in: ids } }, { closedById: { $in: ids } }],
      }),
    },
    {
      collection: 'faculties',
      buildFilter: (ids) => ({ createdById: { $in: ids } }),
    },
    {
      collection: 'programs',
      buildFilter: (ids) => ({ createdById: { $in: ids } }),
    },
    {
      collection: 'audit_logs',
      buildFilter: (ids) => ({ actorId: { $in: ids } }),
    },
  ],
  'لا يمكن حذف المستخدم لوجود سجلات تاريخية أو تدقيقية مرتبطة به؛ يرجى تعطيل الحساب بدلاً من الحذف.',
);

export type UserRaw = InferSchemaType<typeof userSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type UserDocument = HydratedDocument<UserRaw>;

export const UserModel =
  (mongoose.models.User as Model<UserRaw> | undefined) ??
  mongoose.model<UserRaw>('User', userSchema);
