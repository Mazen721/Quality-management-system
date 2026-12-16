import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import { attachPreDeleteReferenceGuard } from '../../utils/reference-guard.js';

const facultySchema = new Schema(
  {
    nameAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 150,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 20,
    },
    descriptionAr: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    createdById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
  },
  {
    collection: 'faculties',
    timestamps: true,
  },
);

facultySchema.index({ code: 1 }, { unique: true });
facultySchema.index({ nameAr: 1 }, { unique: true });
facultySchema.index({ isActive: 1, nameAr: 1 });

attachPreDeleteReferenceGuard(
  facultySchema,
  [
    {
      collection: 'programs',
      buildFilter: (ids) => ({ facultyId: { $in: ids } }),
    },
    {
      collection: 'users',
      buildFilter: (ids) => ({ facultyId: { $in: ids } }),
    },
    {
      collection: 'events',
      buildFilter: (ids) => ({ targetFacultyId: { $in: ids } }),
    },
    {
      collection: 'submissions',
      buildFilter: (ids) => ({ facultyId: { $in: ids } }),
    },
    {
      collection: 'checklist_slots',
      buildFilter: (ids) => ({
        facultyId: { $in: ids },
        currentVersionId: { $ne: null },
      }),
    },
  ],
  'لا يمكن حذف الكلية لوجود برامج أو مستخدمين أو تسليمات مرتبطة بها؛ يرجى تعطيل الكلية بدلاً من الحذف.',
);

export type FacultyRaw = InferSchemaType<typeof facultySchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type FacultyDocument = HydratedDocument<FacultyRaw>;

export const FacultyModel =
  (mongoose.models.Faculty as Model<FacultyRaw> | undefined) ??
  mongoose.model<FacultyRaw>('Faculty', facultySchema);
