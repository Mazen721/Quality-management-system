import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import { CHECKLIST_ITEM_TYPE_VALUES } from '@qms/shared';

/**
 * One checklist item definition owned by one faculty (core round
 * 2026-12-19). The original 13 template items are materialised as
 * definitions per faculty on first sync, so the centre can rename,
 * remove (soft, files preserved) and restore them exactly like items
 * it adds later. Slots link back through (facultyId, itemKey); the
 * same itemKey across faculties is what "apply to all faculties"
 * matches on. The university strategic plan is NOT an item here: it
 * stays the single centre-owned, uncounted slot.
 */
const checklistItemSchema = new Schema(
  {
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      required: true,
    },
    itemKey: { type: String, required: true, trim: true, maxlength: 80 },
    titleAr: { type: String, required: true, trim: true, maxlength: 200 },
    itemType: {
      type: String,
      required: true,
      enum: CHECKLIST_ITEM_TYPE_VALUES,
      default: 'single',
    },
    /** Year labels for yearly items; empty otherwise. */
    years: { type: [String], default: [] },
    fileKind: {
      type: String,
      required: true,
      enum: ['document', 'video'],
      default: 'document',
    },
    groupNumber: { type: Number, required: true, min: 1 },
    sortOrder: { type: Number, required: true },
    /** False = removed by the centre; slots/files preserved for restore. */
    isActive: { type: Boolean, required: true, default: true },
    isTemplate: { type: Boolean, required: true, default: false },
    /**
     * Optional centre deadline (extras round). Null = no deadline at
     * all; never forced. Stored at noon UTC so the calendar date is
     * the same in Africa/Cairo and on UTC servers.
     */
    deadlineAt: { type: Date, default: null },
    removedAt: { type: Date, default: null },
    removedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'checklist_items',
    timestamps: true,
  },
);

checklistItemSchema.index({ facultyId: 1, itemKey: 1 }, { unique: true });
checklistItemSchema.index({ facultyId: 1, isActive: 1, sortOrder: 1 });
checklistItemSchema.index({ itemKey: 1, isActive: 1 });
// Reminder sweep: only items that actually carry a deadline.
checklistItemSchema.index(
  { deadlineAt: 1 },
  { partialFilterExpression: { deadlineAt: { $type: 'date' } } },
);

export type ChecklistItemRaw = InferSchemaType<typeof checklistItemSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type ChecklistItemDocument = HydratedDocument<ChecklistItemRaw>;

export const ChecklistItemModel =
  (mongoose.models.ChecklistItem as Model<ChecklistItemRaw> | undefined) ??
  mongoose.model<ChecklistItemRaw>('ChecklistItem', checklistItemSchema);
