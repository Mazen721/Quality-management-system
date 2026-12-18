import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  EMAIL_DELIVERY_STATUSES,
  EMAIL_DELIVERY_STATUS_VALUES,
  NOTIFICATION_TYPE_VALUES,
  POLYMORPHIC_ENTITY_TYPE_VALUES,
} from '@qms/shared';

const notificationSchema = new Schema(
  {
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      required: true,
      enum: NOTIFICATION_TYPE_VALUES,
    },
    titleAr: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    bodyAr: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },
    entityType: {
      type: String,
      required: true,
      enum: POLYMORPHIC_ENTITY_TYPE_VALUES,
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
    },
    submissionId: {
      type: Schema.Types.ObjectId,
      ref: 'Submission',
      default: null,
    },
    actionPath: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    isRead: {
      type: Boolean,
      required: true,
      default: false,
    },
    readAt: {
      type: Date,
      default: null,
    },
    emailStatus: {
      type: String,
      required: true,
      enum: EMAIL_DELIVERY_STATUS_VALUES,
      default: EMAIL_DELIVERY_STATUSES.PENDING,
    },
    emailError: {
      type: String,
      default: null,
      maxlength: 500,
    },
  },
  {
    collection: 'notifications',
    timestamps: true,
  },
);

notificationSchema.index({ recipientUserId: 1, createdAt: -1 });
notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ eventId: 1 });

export type NotificationRaw = InferSchemaType<typeof notificationSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type NotificationDocument = HydratedDocument<NotificationRaw>;

export const NotificationModel =
  (mongoose.models.Notification as Model<NotificationRaw> | undefined) ??
  mongoose.model<NotificationRaw>('Notification', notificationSchema);
