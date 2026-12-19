import mongoose, {
  Schema,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';

/**
 * Dedupe ledger for deadline reminders (extras round). There is no cron:
 * relevant reads sweep for due reminders and claim each one here first —
 * the unique dedupeKey makes a second sweep (or a concurrent instance)
 * a no-op instead of a duplicate notification. The key embeds the
 * deadline date, so changing the deadline re-arms the reminders.
 */
const checklistReminderLogSchema = new Schema(
  {
    dedupeKey: { type: String, required: true, unique: true, maxlength: 200 },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      required: true,
    },
    itemId: {
      type: Schema.Types.ObjectId,
      ref: 'ChecklistItem',
      required: true,
    },
    /** '7d' | '1d' | 'overdue' */
    kind: { type: String, required: true, maxlength: 20 },
    deadlineAt: { type: Date, required: true },
  },
  {
    collection: 'checklist_reminder_logs',
    timestamps: true,
  },
);

checklistReminderLogSchema.index({ facultyId: 1, createdAt: -1 });

export type ChecklistReminderLogRaw = InferSchemaType<
  typeof checklistReminderLogSchema
> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export const ChecklistReminderLogModel =
  (mongoose.models.ChecklistReminderLog as
    | Model<ChecklistReminderLogRaw>
    | undefined) ??
  mongoose.model<ChecklistReminderLogRaw>(
    'ChecklistReminderLog',
    checklistReminderLogSchema,
  );
