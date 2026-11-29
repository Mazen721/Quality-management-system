import mongoose, {
  Schema,
  type HydratedDocument,
  type InferSchemaType,
  type Model,
  type Types,
} from 'mongoose';
import {
  ALLOWED_FILE_FORMAT_VALUES,
  ALLOWED_MAX_FILE_SIZE_MB,
  EVENT_PRIORITIES,
  EVENT_PRIORITY_VALUES,
  EVENT_SCOPE_VALUES,
  EVENT_SCOPES,
  MIN_FILE_SIZE_MB,
  type EventScope,
} from '@qms/shared';

const standardRefSubSchema = new Schema(
  {
    standardId: { type: Schema.Types.ObjectId, default: undefined },
    standardCode: { type: String, trim: true, maxlength: 40, default: undefined },
    criterionCode: { type: String, trim: true, maxlength: 40, default: undefined },
    domainNameAr: { type: String, trim: true, maxlength: 160, default: undefined },
  },
  { _id: false },
);

const eventSchema = new Schema(
  {
    titleAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 200,
    },
    documentCategoryAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    descriptionAr: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 4000,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    priority: {
      type: String,
      required: true,
      enum: EVENT_PRIORITY_VALUES,
      default: EVENT_PRIORITIES.NORMAL,
    },
    scope: {
      type: String,
      required: true,
      enum: EVENT_SCOPE_VALUES,
    },
    targetFacultyId: {
      type: Schema.Types.ObjectId,
      ref: 'Faculty',
      default: null,
    },
    targetProgramId: {
      type: Schema.Types.ObjectId,
      ref: 'Program',
      default: null,
    },
    allowedFormats: {
      type: [String],
      required: true,
      enum: ALLOWED_FILE_FORMAT_VALUES,
      default: [...ALLOWED_FILE_FORMAT_VALUES],
      validate: {
        validator: (arr: string[]) => Array.isArray(arr) && arr.length >= 1,
        message: 'يجب تحديد صيغة ملف مسموحة واحدة على الأقل.',
      },
    },
    maxFileSizeMb: {
      type: Number,
      required: true,
      min: MIN_FILE_SIZE_MB,
      max: ALLOWED_MAX_FILE_SIZE_MB,
      default: ALLOWED_MAX_FILE_SIZE_MB,
    },
    isVisibleToUnits: {
      type: Boolean,
      required: true,
      default: false,
    },
    hasBeenPublished: {
      type: Boolean,
      required: true,
      default: false,
    },
    firstPublishedAt: {
      type: Date,
      default: null,
    },
    isClosed: {
      type: Boolean,
      required: true,
      default: false,
    },
    closedAt: {
      type: Date,
      default: null,
    },
    closedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    standardRef: {
      type: standardRefSubSchema,
      default: null,
    },
    createdById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
  },
  {
    collection: 'events',
    timestamps: true,
    optimisticConcurrency: true,
  },
);

eventSchema.index({ isVisibleToUnits: 1, isClosed: 1, priority: 1, dueDate: 1 });
eventSchema.index({ scope: 1, hasBeenPublished: 1, isClosed: 1 });
eventSchema.index({ 'standardRef.standardCode': 1 }, { sparse: true });

eventSchema.pre('validate', function () {
  const scope = this.scope as EventScope;
  const hasFaculty = this.targetFacultyId !== null && this.targetFacultyId !== undefined;
  const hasProgram = this.targetProgramId !== null && this.targetProgramId !== undefined;

  if (scope === EVENT_SCOPES.SINGLE_FACULTY) {
    if (!hasFaculty) {
      this.invalidate('targetFacultyId', 'يجب تحديد الكلية المستهدفة عند اختيار نطاق «كلية بعينها».');
    }
    if (hasProgram) {
      this.invalidate('targetProgramId', 'لا يجوز تحديد برنامج أكاديمي لنطاق «كلية بعينها».');
    }
    return;
  }

  if (scope === EVENT_SCOPES.SINGLE_PROGRAM) {
    if (!hasProgram) {
      this.invalidate('targetProgramId', 'يجب تحديد البرنامج الأكاديمي المستهدف.');
    }
    if (!hasFaculty) {
      this.invalidate('targetFacultyId', 'يجب ربط حدث البرنامج بالكلية الأم.');
    }
    return;
  }

  if (hasFaculty) {
    this.invalidate('targetFacultyId', 'لا يجوز تحديد كلية مفردة لنطاق عام.');
  }
  if (hasProgram) {
    this.invalidate('targetProgramId', 'لا يجوز تحديد برنامج مفرد لنطاق عام.');
  }
});

export type EventRaw = InferSchemaType<typeof eventSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};

export type EventDocument = HydratedDocument<EventRaw>;

export const EventModel =
  (mongoose.models.Event as Model<EventRaw> | undefined) ??
  mongoose.model<EventRaw>('Event', eventSchema);
