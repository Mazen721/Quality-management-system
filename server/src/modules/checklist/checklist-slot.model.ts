import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import { CHECKLIST_STATUS_VALUES } from '@qms/shared';

/**
 * One counted document slot in a faculty's fixed checklist (002).
 * The university strategic plan is a single slot with facultyId=null,
 * countedInPercentage=false, shown view-only in every faculty page.
 */
const checklistSlotSchema = new Schema(
  {
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      default: null,
    },
    programId: {
      type: Schema.Types.ObjectId,
      ref: 'Program',
      default: null,
    },
    itemKey: { type: String, required: true, trim: true, maxlength: 60 },
    /** Year label, program id hex, or '' for single slots. */
    subKey: { type: String, default: '', trim: true, maxlength: 60 },
    groupNumber: { type: Number, required: true, min: 1, max: 13 },
    groupTitleAr: { type: String, required: true, trim: true, maxlength: 200 },
    titleAr: { type: String, required: true, trim: true, maxlength: 200 },
    sortOrder: { type: Number, required: true },
    fileKind: {
      type: String,
      required: true,
      enum: ['document', 'video'],
      default: 'document',
    },
    countedInPercentage: { type: Boolean, required: true, default: true },
    isActive: { type: Boolean, required: true, default: true },
    status: {
      type: String,
      required: true,
      enum: CHECKLIST_STATUS_VALUES,
      default: 'MISSING',
    },
    currentVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistFileVersion',
      default: null,
    },
    /** Version that was explicitly approved by the centre (null until approval). */
    approvedVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistFileVersion',
      default: null,
    },
    reviewNoteAr: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: null,
    },
    reviewNoteAt: { type: Date, default: null },
    reviewNoteById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastUploadedAt: { type: Date, default: null },
  },
  {
    collection: 'checklist_slots',
    timestamps: true,
  },
);

checklistSlotSchema.index(
  { facultyId: 1, itemKey: 1, subKey: 1 },
  { unique: true },
);
checklistSlotSchema.index({ facultyId: 1, isActive: 1, sortOrder: 1 });
checklistSlotSchema.index({
  facultyId: 1,
  isActive: 1,
  countedInPercentage: 1,
  status: 1,
});
checklistSlotSchema.index({ facultyId: 1, itemKey: 1, programId: 1, isActive: 1 });
checklistSlotSchema.index({ programId: 1 });

export type ChecklistSlotRaw = InferSchemaType<typeof checklistSlotSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type ChecklistSlotDocument = HydratedDocument<ChecklistSlotRaw>;

export const ChecklistSlotModel =
  (mongoose.models.ChecklistSlot as Model<ChecklistSlotRaw> | undefined) ??
  mongoose.model<ChecklistSlotRaw>('ChecklistSlot', checklistSlotSchema);
