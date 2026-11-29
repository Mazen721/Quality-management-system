import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_VALUES,
  SUBMISSION_TARGET_TYPES,
  SUBMISSION_TARGET_TYPE_VALUES,
  type SubmissionTargetType,
} from '@qms/shared';

const submissionSchema = new Schema(
  {
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
    },
    targetType: {
      type: String,
      required: true,
      enum: SUBMISSION_TARGET_TYPE_VALUES,
    },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      required: true,
    },
    programId: {
      type: Schema.Types.ObjectId,
      ref: 'Program',
      default: null,
    },
    status: {
      type: String,
      required: true,
      enum: SUBMISSION_STATUS_VALUES,
      default: SUBMISSION_STATUSES.REQUIRED,
    },
    currentVersionNumber: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    currentVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'DocumentVersion',
      default: null,
    },
    assignedReviewerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    previousReviewerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    requiresReviewerReassignment: {
      type: Boolean,
      required: true,
      default: false,
    },
    reviewedVersionNumber: {
      type: Number,
      default: null,
    },
    reviewedByReviewerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    finallyApprovedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    finallyApprovedAt: {
      type: Date,
      default: null,
    },
    lastUploadedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'submissions',
    timestamps: true,
    optimisticConcurrency: true,
  },
);

submissionSchema.index(
  { eventId: 1, targetType: 1, facultyId: 1, programId: 1 },
  { unique: true },
);
submissionSchema.index({ facultyId: 1, status: 1, updatedAt: -1 });
submissionSchema.index({ programId: 1, status: 1 }, { sparse: true });
submissionSchema.index({ assignedReviewerId: 1, status: 1, updatedAt: -1 });
submissionSchema.index({ status: 1, requiresReviewerReassignment: 1 });

submissionSchema.pre('validate', function () {
  const targetType = this.targetType as SubmissionTargetType;
  const hasProgram = this.programId !== null && this.programId !== undefined;

  if (targetType === SUBMISSION_TARGET_TYPES.PROGRAM && !hasProgram) {
    this.invalidate('programId', 'يجب تحديد البرنامج الأكاديمي لتسليم على مستوى البرنامج.');
  }
  if (targetType === SUBMISSION_TARGET_TYPES.FACULTY && hasProgram) {
    this.invalidate('programId', 'لا يجوز تحديد برنامج أكاديمي لتسليم على مستوى الكلية.');
  }
});

export type SubmissionRaw = InferSchemaType<typeof submissionSchema> & {
  _id: Types.ObjectId;
  __v: number;
  createdAt: Date;
  updatedAt: Date;
};

export type SubmissionDocument = HydratedDocument<SubmissionRaw>;

export const SubmissionModel =
  (mongoose.models.Submission as Model<SubmissionRaw> | undefined) ??
  mongoose.model<SubmissionRaw>('Submission', submissionSchema);
