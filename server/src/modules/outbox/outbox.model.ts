import mongoose, {
  Schema,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';

/**
 * Outbox-lite: side effects that must not block (or fail) the user's
 * request — audit entries, notifications, and the emails they trigger —
 * are persisted here in one fast insert right after the core save, then
 * executed in the background. If a serverless instance freezes before
 * draining, the next request opportunistically drains pending jobs, so
 * nothing is lost; failures retry a bounded number of times and are
 * logged, never surfaced to the user whose action already succeeded.
 */
const outboxJobSchema = new Schema(
  {
    kind: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      required: true,
      enum: ['pending', 'processing', 'done', 'failed'],
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, required: true, default: 0 },
    claimedAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  { collection: 'outbox_jobs', timestamps: true },
);

outboxJobSchema.index({ status: 1, createdAt: 1 });

export type OutboxJobRaw = InferSchemaType<typeof outboxJobSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const OutboxJobModel =
  (mongoose.models.OutboxJob as Model<OutboxJobRaw> | undefined) ??
  mongoose.model<OutboxJobRaw>('OutboxJob', outboxJobSchema);
