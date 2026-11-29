import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  SUBMISSION_NOTE_TYPES,
  SUBMISSION_NOTE_TYPE_VALUES,
  SUBMISSION_STATUS_VALUES,
  USER_JOB_TITLE_AR_VALUES,
  USER_ROLE_VALUES,
} from '@qms/shared';

const submissionNoteSchema = new Schema(
  {
    submissionId: {
      type: Schema.Types.ObjectId,
      ref: 'Submission',
      required: true,
    },
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
    },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      required: true,
    },
    noteType: {
      type: String,
      required: true,
      enum: SUBMISSION_NOTE_TYPE_VALUES,
    },
    eventSummaryAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 300,
    },
    authorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    authorRole: {
      type: String,
      required: true,
      enum: USER_ROLE_VALUES,
    },
    authorJobTitleAr: {
      type: String,
      required: true,
      enum: USER_JOB_TITLE_AR_VALUES,
    },
    contentAr: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: null,
    },
    linkedVersionNumber: {
      type: Number,
      min: 1,
      default: null,
    },
    fromStatus: {
      type: String,
      enum: SUBMISSION_STATUS_VALUES,
      default: null,
    },
    toStatus: {
      type: String,
      enum: SUBMISSION_STATUS_VALUES,
      default: null,
    },
  },
  {
    collection: 'submission_notes',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

submissionNoteSchema.index({ submissionId: 1, createdAt: 1 });
submissionNoteSchema.index({ facultyId: 1, eventId: 1, createdAt: -1 });

submissionNoteSchema.pre('validate', function () {
  const requiresContent =
    this.noteType === SUBMISSION_NOTE_TYPES.CONVERSATION ||
    this.noteType === SUBMISSION_NOTE_TYPES.ADMIN_RECOVERY;

  if (requiresContent && (!this.contentAr || this.contentAr.trim().length < 2)) {
    this.invalidate('contentAr', 'نص الملاحظة التوضيحية مطلوب (حرفان على الأقل).');
  }
  if (this.contentAr !== null && this.contentAr !== undefined && this.contentAr.trim().length < 2) {
    this.invalidate('contentAr', 'الملاحظة التوضيحية يجب أن لا تقل عن حرفين.');
  }
});

export type SubmissionNoteRaw = InferSchemaType<typeof submissionNoteSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

export type SubmissionNoteDocument = HydratedDocument<SubmissionNoteRaw>;

export const SubmissionNoteModel =
  (mongoose.models.SubmissionNote as Model<SubmissionNoteRaw> | undefined) ??
  mongoose.model<SubmissionNoteRaw>('SubmissionNote', submissionNoteSchema);
