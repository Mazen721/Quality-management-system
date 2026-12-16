import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import { attachPreDeleteReferenceGuard } from '../../utils/reference-guard.js';

const programSchema = new Schema(
  {
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      required: true,
    },
    nameAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 30,
    },
    degreeTypeAr: {
      type: String,
      trim: true,
      maxlength: 60,
      default: 'بكالوريوس',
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
    collection: 'programs',
    timestamps: true,
  },
);

programSchema.index({ code: 1 }, { unique: true });
programSchema.index({ facultyId: 1, nameAr: 1 }, { unique: true });
programSchema.index({ facultyId: 1, isActive: 1 });

attachPreDeleteReferenceGuard(
  programSchema,
  [
    {
      collection: 'events',
      buildFilter: (ids) => ({ targetProgramId: { $in: ids } }),
    },
    {
      collection: 'submissions',
      buildFilter: (ids) => ({ programId: { $in: ids } }),
    },
    {
      collection: 'checklist_slots',
      buildFilter: (ids) => ({
        programId: { $in: ids },
        currentVersionId: { $ne: null },
      }),
    },
  ],
  'لا يمكن حذف البرنامج الأكاديمي لوجود أحداث أو تسليمات مرتبطة به؛ يرجى تعطيل البرنامج بدلاً من الحذف.',
);

export type ProgramRaw = InferSchemaType<typeof programSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type ProgramDocument = HydratedDocument<ProgramRaw>;

export const ProgramModel =
  (mongoose.models.Program as Model<ProgramRaw> | undefined) ??
  mongoose.model<ProgramRaw>('Program', programSchema);
