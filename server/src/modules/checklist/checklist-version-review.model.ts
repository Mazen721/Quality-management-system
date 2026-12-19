import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import { CHECKLIST_VERSION_OUTCOME_VALUES } from '@qms/shared';

/**
 * Centre decision recorded against one uploaded version (core round
 * 2026-12-19). Versions themselves stay immutable; this separate row
 * is what lets «النسخ السابقة» show, for every old version, whether it
 * was approved or sent back with which note — even after the faculty
 * uploads a replacement and the slot's live review note is cleared.
 */
const checklistVersionReviewSchema = new Schema(
  {
    slotId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistSlot',
      required: true,
    },
    versionId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistFileVersion',
      required: true,
    },
    versionNumber: { type: Number, required: true, min: 1 },
    outcome: {
      type: String,
      required: true,
      enum: CHECKLIST_VERSION_OUTCOME_VALUES,
    },
    noteAr: { type: String, trim: true, maxlength: 2000, default: null },
    reviewedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    collection: 'checklist_version_reviews',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

checklistVersionReviewSchema.index({ slotId: 1, versionNumber: 1, createdAt: -1 });

export type ChecklistVersionReviewRaw = InferSchemaType<
  typeof checklistVersionReviewSchema
> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

export type ChecklistVersionReviewDocument =
  HydratedDocument<ChecklistVersionReviewRaw>;

export const ChecklistVersionReviewModel =
  (mongoose.models.ChecklistVersionReview as
    | Model<ChecklistVersionReviewRaw>
    | undefined) ??
  mongoose.model<ChecklistVersionReviewRaw>(
    'ChecklistVersionReview',
    checklistVersionReviewSchema,
  );
