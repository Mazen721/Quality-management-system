import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  TRAINING_ATTACHMENT_FORMAT_VALUES,
  TRAINING_ATTACHMENT_KIND_VALUES,
} from '@qms/shared';

/** Post-course attachment: photo, course report, or analysis report. */
const trainingAttachmentSchema = new Schema(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'TrainingCourse',
      required: true,
    },
    kind: {
      type: String,
      required: true,
      enum: TRAINING_ATTACHMENT_KIND_VALUES,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    fileFormat: {
      type: String,
      required: true,
      enum: TRAINING_ATTACHMENT_FORMAT_VALUES,
    },
    mimeType: { type: String, required: true, trim: true, maxlength: 120 },
    byteSize: { type: Number, required: true, min: 1 },
    sha256Checksum: { type: String, required: true, trim: true },
    storageProvider: {
      type: String,
      required: true,
      enum: ['LOCAL', 'S3', 'CLOUDINARY'],
    },
    storageKey: { type: String, required: true, trim: true, unique: true },
    uploadedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    collection: 'training_attachments',
    timestamps: true,
  },
);

trainingAttachmentSchema.index({ courseId: 1, kind: 1, createdAt: 1 });

export type TrainingAttachmentRaw = InferSchemaType<
  typeof trainingAttachmentSchema
> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type TrainingAttachmentDocument =
  HydratedDocument<TrainingAttachmentRaw>;

export const TrainingAttachmentModel =
  (mongoose.models.TrainingAttachment as
    | Model<TrainingAttachmentRaw>
    | undefined) ??
  mongoose.model<TrainingAttachmentRaw>(
    'TrainingAttachment',
    trainingAttachmentSchema,
  );
