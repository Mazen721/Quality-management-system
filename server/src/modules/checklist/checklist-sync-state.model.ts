import mongoose, {
  Schema,
  type InferSchemaType,
  type Model,
} from 'mongoose';

/**
 * Tiny version marker for checklist bootstrap/dirty checks. Reads consult this
 * single row so they perform zero writes in steady state; a one-time bootstrap
 * (or template version bump) still self-heals existing deployments.
 */
const checklistSyncStateSchema = new Schema(
  {
    _id: { type: String, required: true },
    version: { type: Number, required: true },
  },
  {
    collection: 'checklist_sync_state',
    timestamps: true,
  },
);

export type ChecklistSyncStateRaw = InferSchemaType<
  typeof checklistSyncStateSchema
> & {
  updatedAt: Date;
};

export const ChecklistSyncStateModel =
  (mongoose.models.ChecklistSyncState as
    | Model<ChecklistSyncStateRaw>
    | undefined) ??
  mongoose.model<ChecklistSyncStateRaw>(
    'ChecklistSyncState',
    checklistSyncStateSchema,
  );
