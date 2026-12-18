import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  API_ERROR_CODES,
  CHECKLIST_FILE_FORMAT_VALUES,
  STORAGE_PROVIDERS,
} from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

export class ImmutableChecklistVersionError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: API_ERROR_CODES.IMMUTABLE_RECORD,
      messageAr: 'لا يمكن تعديل أو حذف إصدارات ملفات بنود الكلية المؤرشفة.',
    });
    this.name = 'ImmutableChecklistVersionError';
  }
}

/** Immutable uploaded file version for a checklist slot (never overwritten). */
const checklistFileVersionSchema = new Schema(
  {
    slotId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistSlot',
      required: true,
    },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      default: null,
    },
    versionNumber: { type: Number, required: true, min: 1 },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    fileFormat: {
      type: String,
      required: true,
      enum: CHECKLIST_FILE_FORMAT_VALUES,
    },
    mimeType: { type: String, required: true, trim: true },
    byteSize: { type: Number, required: true, min: 1 },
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
    storageKey: { type: String, required: true, select: false },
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
    collection: 'checklist_file_versions',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

checklistFileVersionSchema.index(
  { slotId: 1, versionNumber: -1 },
  { unique: true },
);
// One stored object = one version; also blocks replaying a direct-upload
// completion for the same Cloudinary asset.
checklistFileVersionSchema.index({ storageKey: 1 }, { unique: true });

function rejectMutation(): never {
  throw new ImmutableChecklistVersionError();
}

checklistFileVersionSchema.pre('save', function () {
  if (!this.isNew) {
    rejectMutation();
  }
});
checklistFileVersionSchema.pre(
  ['updateOne', 'deleteOne'],
  { document: true, query: true },
  rejectMutation,
);
checklistFileVersionSchema.pre(
  [
    'updateMany',
    'findOneAndUpdate',
    'findOneAndReplace',
    'replaceOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  { document: false, query: true },
  rejectMutation,
);
checklistFileVersionSchema.pre('bulkWrite', rejectMutation);

export type ChecklistFileVersionRaw = InferSchemaType<
  typeof checklistFileVersionSchema
> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

export type ChecklistFileVersionDocument =
  HydratedDocument<ChecklistFileVersionRaw>;

export const ChecklistFileVersionModel =
  (mongoose.models.ChecklistFileVersion as
    | Model<ChecklistFileVersionRaw>
    | undefined) ??
  mongoose.model<ChecklistFileVersionRaw>(
    'ChecklistFileVersion',
    checklistFileVersionSchema,
  );
