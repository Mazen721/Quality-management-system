import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';

const ratingField = {
  type: Number,
  required: true,
  min: 1,
  max: 5,
  validate: {
    validator: (value: number) => Number.isInteger(value),
    message: 'التقييم لازم يكون رقم صحيح من 1 لـ5.',
  },
};

/** One in-system evaluation per account per course (unique index). */
const trainingEvaluationSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'TrainingCourse',
      required: true,
    },
    evaluatorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    overallRating: ratingField,
    lecturerRating: ratingField,
    contentRating: ratingField,
    organizationRating: ratingField,
    benefitRating: ratingField,
    notesAr: { type: String, trim: true, maxlength: 2000, default: null },
  },
  {
    collection: 'training_evaluations',
    timestamps: true,
  },
);

trainingEvaluationSchema.index(
  { courseId: 1, evaluatorId: 1 },
  { unique: true },
);

export type TrainingEvaluationRaw = InferSchemaType<
  typeof trainingEvaluationSchema
> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type TrainingEvaluationDocument =
  HydratedDocument<TrainingEvaluationRaw>;

export const TrainingEvaluationModel =
  (mongoose.models.TrainingEvaluation as
    | Model<TrainingEvaluationRaw>
    | undefined) ??
  mongoose.model<TrainingEvaluationRaw>(
    'TrainingEvaluation',
    trainingEvaluationSchema,
  );
