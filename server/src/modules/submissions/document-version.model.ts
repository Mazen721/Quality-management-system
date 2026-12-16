import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  ALLOWED_FILE_FORMAT_VALUES,
  API_ERROR_CODES,
  STORAGE_PROVIDERS,
} from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

export class ImmutableDocumentVersionError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: API_ERROR_CODES.IMMUTABLE_RECORD,
      messageAr: 'لا يمكن تعديل أو حذف إصدارات الوثائق المؤرشفة.',
    });
    this.name = 'ImmutableDocumentVersionError';
  }
}

const documentVersionSchema = new Schema(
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
    versionNumber: {
      type: Number,
      required: true,
      min: 1,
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
      enum: ALLOWED_FILE_FORMAT_VALUES,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
    },
    byteSize: {
      type: Number,
      required: true,
      min: 1,
      max: 26_214_400,
    },
    sha256Checksum: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
    },
    storageProvider: {
      type: String,
      required: true,
      enum: [
        STORAGE_PROVIDERS.LOCAL,
        STORAGE_PROVIDERS.S3,
        STORAGE_PROVIDERS.CLOUDINARY,
      ],
      default: STORAGE_PROVIDERS.LOCAL,
    },
    storageKey: {
      type: String,
      required: true,
      select: false,
    },
    uploadNoteAr: {
      type: String,
      trim: true,
      minlength: 2,
      maxlength: 2000,
      default: null,
    },
    uploadedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    collection: 'document_versions',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

documentVersionSchema.index(
  { submissionId: 1, versionNumber: -1 },
  { unique: true },
);

function rejectDocumentVersionMutation(): never {
  throw new ImmutableDocumentVersionError();
}

documentVersionSchema.pre(
  ['updateOne', 'deleteOne'],
  { document: true, query: true },
  rejectDocumentVersionMutation,
);

documentVersionSchema.pre(
  [
    'updateMany',
    'findOneAndUpdate',
    'findOneAndReplace',
    'replaceOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  { document: false, query: true },
  rejectDocumentVersionMutation,
);

documentVersionSchema.pre('bulkWrite', rejectDocumentVersionMutation);

export type DocumentVersionRaw = InferSchemaType<typeof documentVersionSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

export type DocumentVersionDocument = HydratedDocument<DocumentVersionRaw>;

export const DocumentVersionModel =
  (mongoose.models.DocumentVersion as Model<DocumentVersionRaw> | undefined) ??
  mongoose.model<DocumentVersionRaw>('DocumentVersion', documentVersionSchema);
