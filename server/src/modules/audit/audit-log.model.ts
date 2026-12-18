import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPE_VALUES,
  USER_ROLE_VALUES,
} from '@qms/shared';
import { AppError } from '../../utils/app-error.js';

export class ImmutableAuditLogError extends AppError {
  constructor() {
    super({
      statusCode: 403,
      code: API_ERROR_CODES.IMMUTABLE_RECORD,
      messageAr: 'سجل التدقيق غير قابل للتعديل أو الحذف نهائياً.',
    });
    this.name = 'ImmutableAuditLogError';
  }
}

const auditLogSchema = new Schema(
  {
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    actorNameAr: {
      type: String,
      required: true,
      trim: true,
    },
    actorRole: {
      type: String,
      required: true,
      enum: [...USER_ROLE_VALUES, 'ANONYMOUS'],
    },
    actorJobTitleAr: {
      type: String,
      required: true,
      trim: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    summaryAr: {
      type: String,
      required: true,
      trim: true,
    },
    entityType: {
      type: String,
      required: true,
      enum: POLYMORPHIC_ENTITY_TYPE_VALUES,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
    },
    facultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      default: null,
    },
    beforeState: {
      type: Schema.Types.Mixed,
      default: null,
    },
    afterState: {
      type: Schema.Types.Mixed,
      default: null,
    },
    ipAddress: {
      type: String,
      required: true,
      default: 'unknown',
    },
    userAgent: {
      type: String,
      required: true,
      maxlength: 500,
      default: 'unknown',
    },
  },
  {
    collection: 'audit_logs',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ actorRole: 1, createdAt: -1 });
auditLogSchema.index({ actorJobTitleAr: 1, createdAt: -1 });

function rejectAuditLogMutation(): never {
  throw new ImmutableAuditLogError();
}

auditLogSchema.pre('save', function () {
  if (!this.isNew) {
    rejectAuditLogMutation();
  }
});

auditLogSchema.pre(
  ['updateOne', 'deleteOne'],
  { document: true, query: true },
  rejectAuditLogMutation,
);

auditLogSchema.pre(
  [
    'updateMany',
    'findOneAndUpdate',
    'findOneAndReplace',
    'replaceOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  { document: false, query: true },
  rejectAuditLogMutation,
);

auditLogSchema.pre('bulkWrite', rejectAuditLogMutation);

export type AuditLogRaw = InferSchemaType<typeof auditLogSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
};

export type AuditLogDocument = HydratedDocument<AuditLogRaw>;

export const AuditLogModel =
  (mongoose.models.AuditLog as Model<AuditLogRaw> | undefined) ??
  mongoose.model<AuditLogRaw>('AuditLog', auditLogSchema);
