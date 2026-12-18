import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  TRAINING_AUDIENCE_VALUES,
  TRAINING_COURSE_STATUS_VALUES,
  TRAINING_SCOPE_VALUES,
} from '@qms/shared';

/**
 * 003-training: one training course. Scope UNIVERSITY targets every
 * faculty; FACULTIES targets only targetFacultyIds. Drafts are visible to
 * the creator and the centre only.
 */
const trainingCourseSchema = new Schema(
  {
    titleAr: { type: String, required: true, trim: true, maxlength: 200 },
    descriptionAr: { type: String, trim: true, maxlength: 4000, default: null },
    lecturerNameAr: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    placeAr: { type: String, trim: true, maxlength: 200, default: null },
    startsAt: { type: Date, required: true },
    audience: {
      type: String,
      required: true,
      enum: TRAINING_AUDIENCE_VALUES,
    },
    scope: { type: String, required: true, enum: TRAINING_SCOPE_VALUES },
    targetFacultyIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Faculty' }],
      default: [],
    },
    status: {
      type: String,
      required: true,
      enum: TRAINING_COURSE_STATUS_VALUES,
      default: 'DRAFT',
    },
    externalFormUrl: { type: String, trim: true, maxlength: 2048, default: null },
    extraLinkUrl: { type: String, trim: true, maxlength: 2048, default: null },
    createdById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    publishedAt: { type: Date, default: null },
  },
  {
    collection: 'training_courses',
    timestamps: true,
  },
);

trainingCourseSchema.index({ status: 1, startsAt: 1 });
trainingCourseSchema.index({ status: 1, scope: 1, startsAt: 1 });
trainingCourseSchema.index({ status: 1, targetFacultyIds: 1, startsAt: 1 });
trainingCourseSchema.index({ targetFacultyIds: 1, status: 1 });
trainingCourseSchema.index({ createdById: 1, status: 1, startsAt: 1 });
trainingCourseSchema.index({ createdById: 1, status: 1 });

export type TrainingCourseRaw = InferSchemaType<typeof trainingCourseSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type TrainingCourseDocument = HydratedDocument<TrainingCourseRaw>;

export const TrainingCourseModel =
  (mongoose.models.TrainingCourse as Model<TrainingCourseRaw> | undefined) ??
  mongoose.model<TrainingCourseRaw>('TrainingCourse', trainingCourseSchema);
