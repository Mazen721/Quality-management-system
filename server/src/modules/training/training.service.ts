import { createHash, randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import mongoose, { type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  POLYMORPHIC_ENTITY_TYPES,
  TRAINING_ATTACHMENT_KINDS,
  TRAINING_COURSE_STATUSES,
  TRAINING_DOCUMENT_MAX_MB,
  TRAINING_EVALUATION_QUESTIONS,
  TRAINING_PHOTO_MAX_MB,
  TRAINING_SCOPES,
  USER_ROLES,
  type CreateTrainingCourseInput,
  type CreateTrainingEvaluationInput,
  type TrainingAttachmentDto,
  type TrainingAttachmentFormat,
  type TrainingAttachmentKind,
  type TrainingCourseDto,
  type TrainingCourseListItemDto,
  type TrainingDirectUploadCompleteInput,
  type TrainingDirectUploadIntentDto,
  type TrainingDirectUploadIntentInput,
  type TrainingEvaluationQuestionKey,
  type TrainingEvaluationSummaryDto,
  type TrainingListDto,
  type TrainingListFilter,
  type UpdateTrainingCourseInput,
} from '@qms/shared';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import {
  getStorageProvider,
  getStorageProviderByName,
} from '../../providers/storage/storage.provider.js';
import { validateUploadedFileBuffer } from '../../providers/storage/file-validator.js';
import { AppError } from '../../utils/app-error.js';
import { AuditService, toAuditActor } from '../audit/audit.service.js';
import { FacultyModel } from '../hierarchy/faculty.model.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UserModel } from '../users/user.model.js';
import {
  TrainingAttachmentModel,
  type TrainingAttachmentDocument,
  type TrainingAttachmentRaw,
} from './training-attachment.model.js';
import {
  TrainingCourseModel,
  type TrainingCourseDocument,
  type TrainingCourseRaw,
} from './training-course.model.js';
import {
  TrainingEvaluationModel,
  type TrainingEvaluationRaw,
} from './training-evaluation.model.js';

/**
 * 003-training service. Decisions (Mazen, 2026-12-17): centre creates for
 * university / one faculty / several faculties; faculty manager own faculty
 * only; scoped visibility; creator picks draft or publish; both evaluation
 * routes; any viewer evaluates once except the creator; attachments are
 * uploaded files/photos plus optional links; percentages untouched.
 * Assumptions flagged to Mazen: reviewer read-only (published courses, no
 * create/evaluate), system admin has no training role, in-system evaluation
 * opens once the course date has passed.
 */

function forbidden(messageAr: string): AppError {
  return new AppError({
    statusCode: 403,
    code: API_ERROR_CODES.FORBIDDEN_SCOPE,
    messageAr,
  });
}

function notFound(messageAr: string): AppError {
  return new AppError({
    statusCode: 404,
    code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
    messageAr,
  });
}

function conflict(messageAr: string): AppError {
  return new AppError({
    statusCode: 409,
    code: API_ERROR_CODES.STATE_CONFLICT,
    messageAr,
  });
}

function isCentre(actor: AuthenticatedActor): boolean {
  return actor.role === USER_ROLES.CENTER_ADMIN;
}

function isFacultyManager(actor: AuthenticatedActor): boolean {
  return actor.role === USER_ROLES.FACULTY_UNIT_DIRECTOR;
}

function assertTrainingRole(actor: AuthenticatedActor): void {
  if (actor.role === USER_ROLES.SYSTEM_ADMIN) {
    throw forbidden(
      'قسم التدريب للمركز ومديري وحدات الجودة بالكليات والمراجع؛ مسؤول النظام شغله الإعداد بس.',
    );
  }
}

function assertCanCreate(actor: AuthenticatedActor): void {
  assertTrainingRole(actor);
  if (!isCentre(actor) && !isFacultyManager(actor)) {
    throw forbidden('إنشاء الدورات التدريبية للمركز ومديري وحدات الجودة بالكليات بس؛ المراجع للعرض فقط.');
  }
  if (isFacultyManager(actor) && !actor.facultyObjectId) {
    throw forbidden('حسابك مش مربوط بكلية بعد؛ كلم مسؤول النظام عشان يربط الحساب بكليتك قبل إنشاء دورة.');
  }
}

/** Published-scope visibility, ignoring draft rules. */
function isInActorScope(
  actor: AuthenticatedActor,
  course: Pick<TrainingCourseRaw, 'scope' | 'targetFacultyIds'>,
): boolean {
  if (isCentre(actor) || actor.role === USER_ROLES.REVIEWER) return true;
  if (course.scope === TRAINING_SCOPES.UNIVERSITY) return true;
  if (!actor.facultyObjectId) return false;
  return course.targetFacultyIds.some((id) =>
    id.equals(actor.facultyObjectId!),
  );
}

function canViewCourse(
  actor: AuthenticatedActor,
  course: TrainingCourseRaw,
): boolean {
  if (actor.role === USER_ROLES.SYSTEM_ADMIN) return false;
  if (course.status === TRAINING_COURSE_STATUSES.DRAFT) {
    return isCentre(actor) || course.createdById.equals(actor.objectId);
  }
  return isInActorScope(actor, course);
}

function canManageCourse(
  actor: AuthenticatedActor,
  course: TrainingCourseRaw,
): boolean {
  return isCentre(actor) || course.createdById.equals(actor.objectId);
}

async function loadCourseOr404(
  courseId: string,
): Promise<TrainingCourseDocument> {
  if (!mongoose.isValidObjectId(courseId)) {
    throw notFound('الدورة التدريبية المطلوبة غير موجودة.');
  }
  const course = await TrainingCourseModel.findById(courseId);
  if (!course) {
    throw notFound('الدورة التدريبية المطلوبة غير موجودة.');
  }
  return course;
}

async function loadVisibleCourse(
  actor: AuthenticatedActor,
  courseId: string,
): Promise<TrainingCourseDocument> {
  assertTrainingRole(actor);
  const course = await loadCourseOr404(courseId);
  if (!canViewCourse(actor, course.toObject())) {
    throw forbidden(
      course.status === TRAINING_COURSE_STATUSES.DRAFT
        ? 'الدورة دي لسه مسودة، وبتظهر للي أنشأها وللمركز بس.'
        : 'الدورة دي مش موجهة لكليتك، فلا تظهر في نطاقك.',
    );
  }
  return course;
}

/**
 * Validates + normalizes the target scope for the actor. Faculty managers
 * are pinned to their own faculty whatever the client sent; the centre may
 * target the university, one faculty, or several.
 */
async function resolveTargetScope(
  actor: AuthenticatedActor,
  input: { scope: string; targetFacultyIds: string[] },
): Promise<{ scope: 'UNIVERSITY' | 'FACULTIES'; targetFacultyIds: Types.ObjectId[] }> {
  if (isFacultyManager(actor)) {
    if (input.scope === TRAINING_SCOPES.UNIVERSITY) {
      throw forbidden('مدير الكلية ينشئ دورات لكليته بس؛ دورات الجامعة كلها بينشئها المركز.');
    }
    const own = actor.facultyObjectId!;
    const others = input.targetFacultyIds.filter(
      (id) => id !== own.toHexString(),
    );
    if (others.length > 0) {
      throw forbidden('مدير الكلية ينشئ دورات لكليته بس، مش لكليات تانية.');
    }
    return { scope: TRAINING_SCOPES.FACULTIES, targetFacultyIds: [own] };
  }

  if (input.scope === TRAINING_SCOPES.UNIVERSITY) {
    return { scope: TRAINING_SCOPES.UNIVERSITY, targetFacultyIds: [] };
  }
  const faculties = await FacultyModel.find({
    _id: { $in: input.targetFacultyIds },
    isActive: true,
  })
    .select('_id')
    .lean<Array<{ _id: Types.ObjectId }>>();
  if (faculties.length !== input.targetFacultyIds.length) {
    throw new AppError({
      statusCode: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      messageAr: 'في كلية من الكليات المستهدفة غير موجودة أو موقوفة؛ راجع اختيار الكليات.',
    });
  }
  return {
    scope: TRAINING_SCOPES.FACULTIES,
    targetFacultyIds: faculties.map((f) => f._id),
  };
}

async function facultyNamesById(
  ids: readonly Types.ObjectId[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const faculties = await FacultyModel.find({ _id: { $in: ids } })
    .select('_id nameAr')
    .lean<Array<{ _id: Types.ObjectId; nameAr: string }>>();
  return new Map(faculties.map((f) => [f._id.toHexString(), f.nameAr]));
}

async function userNamesById(
  ids: readonly Types.ObjectId[],
): Promise<Map<string, string>> {
  const unique = [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
  if (unique.length === 0) return new Map();
  const users = await UserModel.find({ _id: { $in: unique } })
    .select('_id fullNameAr')
    .lean<Array<{ _id: Types.ObjectId; fullNameAr: string }>>();
  return new Map(users.map((u) => [u._id.toHexString(), u.fullNameAr]));
}

export function summarizeEvaluations(
  evaluations: readonly Pick<
    TrainingEvaluationRaw,
    TrainingEvaluationQuestionKey
  >[],
): TrainingEvaluationSummaryDto {
  const averages = {} as Record<TrainingEvaluationQuestionKey, number | null>;
  for (const question of TRAINING_EVALUATION_QUESTIONS) {
    if (evaluations.length === 0) {
      averages[question.key] = null;
    } else {
      const sum = evaluations.reduce((acc, e) => acc + e[question.key], 0);
      averages[question.key] =
        Math.round((sum / evaluations.length) * 10) / 10;
    }
  }
  return { evaluatorsCount: evaluations.length, averages };
}

function evaluateBlockedReason(
  actor: AuthenticatedActor,
  course: TrainingCourseRaw,
  alreadyEvaluated: boolean,
): string | null {
  if (course.status !== TRAINING_COURSE_STATUSES.PUBLISHED) {
    return 'التقييم بيفتح بعد نشر الدورة.';
  }
  if (course.createdById.equals(actor.objectId)) {
    return 'اللي أنشأ الدورة ما يقيمهاش؛ التقييم للي شايفينها من الحسابات التانية.';
  }
  if (actor.role === USER_ROLES.REVIEWER) {
    return 'المراجع للعرض فقط في قسم التدريب.';
  }
  if (course.startsAt.getTime() > Date.now()) {
    return 'التقييم بيفتح بعد ميعاد الدورة ما يعدي.';
  }
  if (alreadyEvaluated) {
    return 'انت قيمت الدورة دي قبل كده؛ التقييم مرة واحدة لكل حساب.';
  }
  return null;
}

async function mapCourseToDto(
  actor: AuthenticatedActor,
  course: TrainingCourseRaw,
): Promise<TrainingCourseDto> {
  const [facultyNames, creatorNames, evaluations, attachments] =
    await Promise.all([
      facultyNamesById(course.targetFacultyIds),
      userNamesById([course.createdById]),
      TrainingEvaluationModel.find({ courseId: course._id }).lean<
        TrainingEvaluationRaw[]
      >(),
      TrainingAttachmentModel.find({ courseId: course._id })
        .sort({ createdAt: 1 })
        .lean<TrainingAttachmentRaw[]>(),
    ]);
  const uploaderNames = await userNamesById(
    attachments.map((a) => a.uploadedById),
  );
  const mine = evaluations.find((e) => e.evaluatorId.equals(actor.objectId));
  const blockedReason = evaluateBlockedReason(actor, course, Boolean(mine));
  const manage = canManageCourse(actor, course);

  return {
    id: course._id.toHexString(),
    titleAr: course.titleAr,
    descriptionAr: course.descriptionAr ?? null,
    lecturerNameAr: course.lecturerNameAr,
    placeAr: course.placeAr ?? null,
    startsAt: course.startsAt.toISOString(),
    audience: course.audience,
    scope: course.scope,
    targetFaculties: course.targetFacultyIds.map((id) => ({
      facultyId: id.toHexString(),
      facultyNameAr: facultyNames.get(id.toHexString()) ?? 'كلية',
    })),
    status: course.status,
    externalFormUrl: course.externalFormUrl ?? null,
    extraLinkUrl: course.extraLinkUrl ?? null,
    createdByNameAr: creatorNames.get(course.createdById.toHexString()) ?? null,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
    publishedAt: course.publishedAt ? course.publishedAt.toISOString() : null,
    permissions: {
      canEdit: manage,
      canPublish:
        manage && course.status === TRAINING_COURSE_STATUSES.DRAFT,
      canUnpublish:
        manage && course.status === TRAINING_COURSE_STATUSES.PUBLISHED,
      canDelete: manage,
      canUploadAttachments: manage,
      canEvaluate: blockedReason === null,
      evaluateBlockedReasonAr: blockedReason,
    },
    evaluationSummary: summarizeEvaluations(evaluations),
    myEvaluation: mine
      ? {
          overallRating: mine.overallRating,
          lecturerRating: mine.lecturerRating,
          contentRating: mine.contentRating,
          organizationRating: mine.organizationRating,
          benefitRating: mine.benefitRating,
          notesAr: mine.notesAr ?? null,
        }
      : null,
    attachments: attachments.map((a) => ({
      id: a._id.toHexString(),
      kind: a.kind,
      originalFilename: a.originalFilename,
      fileFormat: a.fileFormat,
      byteSize: a.byteSize,
      uploadedAt: a.createdAt.toISOString(),
      uploadedByNameAr:
        uploaderNames.get(a.uploadedById.toHexString()) ?? null,
      canDelete: manage || a.uploadedById.equals(actor.objectId),
    })),
  };
}

async function auditCourse(params: {
  actor: AuthenticatedActor;
  action: string;
  summaryAr: string;
  course: TrainingCourseRaw;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  req?: Request;
}): Promise<void> {
  await AuditService.record({
    actor: toAuditActor(params.actor),
    action: params.action,
    summaryAr: params.summaryAr,
    entityType: POLYMORPHIC_ENTITY_TYPES.TRAINING_COURSE,
    entityId: params.course._id,
    facultyId:
      params.course.targetFacultyIds.length === 1
        ? params.course.targetFacultyIds[0]
        : null,
    beforeState: params.beforeState ?? null,
    afterState: params.afterState ?? null,
    req: params.req,
  }).catch(() => undefined);
}

async function notifyPublished(
  actor: AuthenticatedActor,
  course: TrainingCourseRaw,
): Promise<void> {
  await NotificationsService.notifyTrainingCoursePublished({
    courseId: course._id,
    titleAr: course.titleAr,
    targetFacultyIds:
      course.scope === TRAINING_SCOPES.UNIVERSITY
        ? null
        : course.targetFacultyIds,
    creatorId: actor.id,
    creatorIsCentre: isCentre(actor),
  }).catch(() => undefined);
}

export class TrainingService {
  static async listCourses(
    actor: AuthenticatedActor,
    filter: TrainingListFilter,
  ): Promise<TrainingListDto> {
    assertTrainingRole(actor);

    const visibility: Record<string, unknown>[] = [
      { status: TRAINING_COURSE_STATUSES.PUBLISHED },
      { createdById: actor.objectId },
    ];
    if (isCentre(actor)) {
      visibility.push({ status: TRAINING_COURSE_STATUSES.DRAFT });
    }
    const courses = await TrainingCourseModel.find({ $or: visibility })
      .sort({ startsAt: 1 })
      .lean<TrainingCourseRaw[]>();

    const now = Date.now();
    const visible = courses.filter((course) => {
      if (!canViewCourse(actor, course)) return false;
      switch (filter) {
        case 'UPCOMING':
          return (
            course.status === TRAINING_COURSE_STATUSES.PUBLISHED &&
            course.startsAt.getTime() >= now
          );
        case 'PAST':
          return (
            course.status === TRAINING_COURSE_STATUSES.PUBLISHED &&
            course.startsAt.getTime() < now
          );
        case 'MY_DRAFTS':
          return (
            course.status === TRAINING_COURSE_STATUSES.DRAFT &&
            course.createdById.equals(actor.objectId)
          );
        default:
          return true;
      }
    });
    // Upcoming first (nearest), then past (most recent), drafts last.
    visible.sort((a, b) => {
      const rank = (c: TrainingCourseRaw) =>
        c.status === TRAINING_COURSE_STATUSES.DRAFT
          ? 2
          : c.startsAt.getTime() >= now
            ? 0
            : 1;
      const byRank = rank(a) - rank(b);
      if (byRank !== 0) return byRank;
      return rank(a) === 1
        ? b.startsAt.getTime() - a.startsAt.getTime()
        : a.startsAt.getTime() - b.startsAt.getTime();
    });

    const courseIds = visible.map((c) => c._id);
    const [evaluations, attachmentCounts, facultyNames, creatorNames] =
      await Promise.all([
        TrainingEvaluationModel.find({ courseId: { $in: courseIds } })
          .select('courseId overallRating')
          .lean<Array<Pick<TrainingEvaluationRaw, 'courseId' | 'overallRating'>>>(),
        TrainingAttachmentModel.aggregate<{ _id: Types.ObjectId; count: number }>([
          { $match: { courseId: { $in: courseIds } } },
          { $group: { _id: '$courseId', count: { $sum: 1 } } },
        ]),
        facultyNamesById(visible.flatMap((c) => c.targetFacultyIds)),
        userNamesById(visible.map((c) => c.createdById)),
      ]);
    const evalByCourse = new Map<string, number[]>();
    for (const e of evaluations) {
      const key = e.courseId.toHexString();
      evalByCourse.set(key, [...(evalByCourse.get(key) ?? []), e.overallRating]);
    }
    const attachmentsByCourse = new Map(
      attachmentCounts.map((row) => [row._id.toHexString(), row.count]),
    );

    const items: TrainingCourseListItemDto[] = visible.map((course) => {
      const ratings = evalByCourse.get(course._id.toHexString()) ?? [];
      return {
        id: course._id.toHexString(),
        titleAr: course.titleAr,
        lecturerNameAr: course.lecturerNameAr,
        placeAr: course.placeAr ?? null,
        startsAt: course.startsAt.toISOString(),
        audience: course.audience,
        scope: course.scope,
        targetFacultyNamesAr: course.targetFacultyIds.map(
          (id) => facultyNames.get(id.toHexString()) ?? 'كلية',
        ),
        status: course.status,
        createdByNameAr:
          creatorNames.get(course.createdById.toHexString()) ?? null,
        isMine: course.createdById.equals(actor.objectId),
        evaluatorsCount: ratings.length,
        overallAverage:
          ratings.length === 0
            ? null
            : Math.round(
                (ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10,
              ) / 10,
        attachmentsCount:
          attachmentsByCourse.get(course._id.toHexString()) ?? 0,
      };
    });

    let targetableFaculties: TrainingListDto['permissions']['targetableFaculties'] =
      [];
    if (isCentre(actor)) {
      const faculties = await FacultyModel.find({ isActive: true })
        .sort({ nameAr: 1 })
        .select('_id nameAr')
        .lean<Array<{ _id: Types.ObjectId; nameAr: string }>>();
      targetableFaculties = faculties.map((f) => ({
        facultyId: f._id.toHexString(),
        facultyNameAr: f.nameAr,
      }));
    } else if (isFacultyManager(actor) && actor.facultyObjectId) {
      const names = await facultyNamesById([actor.facultyObjectId]);
      targetableFaculties = [
        {
          facultyId: actor.facultyObjectId.toHexString(),
          facultyNameAr:
            names.get(actor.facultyObjectId.toHexString()) ?? 'كليتي',
        },
      ];
    }

    return {
      courses: items,
      permissions: {
        canCreate: isCentre(actor) || isFacultyManager(actor),
        targetableFaculties,
        canTargetUniversity: isCentre(actor),
      },
    };
  }

  static async getCourse(
    actor: AuthenticatedActor,
    courseId: string,
  ): Promise<TrainingCourseDto> {
    const course = await loadVisibleCourse(actor, courseId);
    return mapCourseToDto(actor, course.toObject());
  }

  static async createCourse(params: {
    actor: AuthenticatedActor;
    input: CreateTrainingCourseInput;
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { actor, input, req } = params;
    assertCanCreate(actor);
    const target = await resolveTargetScope(actor, input);
    const course = await TrainingCourseModel.create({
      titleAr: input.titleAr,
      descriptionAr: input.descriptionAr ?? null,
      lecturerNameAr: input.lecturerNameAr,
      placeAr: input.placeAr ?? null,
      startsAt: new Date(input.startsAt),
      audience: input.audience,
      scope: target.scope,
      targetFacultyIds: target.targetFacultyIds,
      status: input.status,
      externalFormUrl: input.externalFormUrl ?? null,
      extraLinkUrl: input.extraLinkUrl ?? null,
      createdById: actor.objectId,
      publishedAt:
        input.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? new Date()
          : null,
    });
    const raw = course.toObject();
    await auditCourse({
      actor,
      action: 'TRAINING_COURSE_CREATED',
      summaryAr:
        input.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? `أنشأ ونشر دورة تدريبية «${raw.titleAr}».`
          : `حفظ مسودة دورة تدريبية «${raw.titleAr}».`,
      course: raw,
      afterState: { status: raw.status, scope: raw.scope },
      req,
    });
    if (raw.status === TRAINING_COURSE_STATUSES.PUBLISHED) {
      await notifyPublished(actor, raw);
    }
    return mapCourseToDto(actor, raw);
  }

  static async updateCourse(params: {
    actor: AuthenticatedActor;
    courseId: string;
    input: UpdateTrainingCourseInput;
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { actor, input, req } = params;
    const course = await loadVisibleCourse(actor, params.courseId);
    if (!canManageCourse(actor, course.toObject())) {
      throw forbidden('تعديل الدورة للي أنشأها وللمركز بس.');
    }
    const target = await resolveTargetScope(actor, input);
    course.titleAr = input.titleAr;
    course.descriptionAr = input.descriptionAr ?? null;
    course.lecturerNameAr = input.lecturerNameAr;
    course.placeAr = input.placeAr ?? null;
    course.startsAt = new Date(input.startsAt);
    course.audience = input.audience;
    course.scope = target.scope;
    course.targetFacultyIds = target.targetFacultyIds;
    course.externalFormUrl = input.externalFormUrl ?? null;
    course.extraLinkUrl = input.extraLinkUrl ?? null;
    await course.save();
    const raw = course.toObject();
    await auditCourse({
      actor,
      action: 'TRAINING_COURSE_UPDATED',
      summaryAr: `عدّل دورة تدريبية «${raw.titleAr}».`,
      course: raw,
      afterState: { status: raw.status, scope: raw.scope },
      req,
    });
    return mapCourseToDto(actor, raw);
  }

  static async setCourseStatus(params: {
    actor: AuthenticatedActor;
    courseId: string;
    status: 'DRAFT' | 'PUBLISHED';
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { actor, req } = params;
    const course = await loadVisibleCourse(actor, params.courseId);
    if (!canManageCourse(actor, course.toObject())) {
      throw forbidden(
        params.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? 'نشر الدورة للي أنشأها وللمركز بس.'
          : 'إرجاع الدورة لمسودة للي أنشأها وللمركز بس.',
      );
    }
    if (course.status === params.status) {
      throw conflict(
        params.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? 'الدورة دي معلنة بالفعل.'
          : 'الدورة دي مسودة بالفعل.',
      );
    }
    const before = course.status;
    course.status = params.status;
    course.publishedAt =
      params.status === TRAINING_COURSE_STATUSES.PUBLISHED
        ? new Date()
        : null;
    await course.save();
    const raw = course.toObject();
    await auditCourse({
      actor,
      action:
        params.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? 'TRAINING_COURSE_PUBLISHED'
          : 'TRAINING_COURSE_UNPUBLISHED',
      summaryAr:
        params.status === TRAINING_COURSE_STATUSES.PUBLISHED
          ? `نشر دورة تدريبية «${raw.titleAr}».`
          : `رجّع دورة «${raw.titleAr}» لمسودة.`,
      course: raw,
      beforeState: { status: before },
      afterState: { status: raw.status },
      req,
    });
    if (params.status === TRAINING_COURSE_STATUSES.PUBLISHED) {
      await notifyPublished(actor, raw);
    }
    return mapCourseToDto(actor, raw);
  }

  static async deleteCourse(params: {
    actor: AuthenticatedActor;
    courseId: string;
    req: Request;
  }): Promise<{ deleted: true }> {
    const { actor, req } = params;
    const course = await loadVisibleCourse(actor, params.courseId);
    if (!canManageCourse(actor, course.toObject())) {
      throw forbidden('حذف الدورة للي أنشأها وللمركز بس.');
    }
    const raw = course.toObject();
    const attachments = await TrainingAttachmentModel.find({
      courseId: course._id,
    }).lean<TrainingAttachmentRaw[]>();
    for (const attachment of attachments) {
      await getStorageProviderByName(attachment.storageProvider)
        .deleteObject(attachment.storageKey)
        .catch(() => undefined);
    }
    await TrainingAttachmentModel.deleteMany({ courseId: course._id });
    await TrainingEvaluationModel.deleteMany({ courseId: course._id });
    await course.deleteOne();
    await auditCourse({
      actor,
      action: 'TRAINING_COURSE_DELETED',
      summaryAr: `حذف دورة تدريبية «${raw.titleAr}».`,
      course: raw,
      beforeState: { status: raw.status },
      req,
    });
    return { deleted: true };
  }

  static async createEvaluation(params: {
    actor: AuthenticatedActor;
    courseId: string;
    input: CreateTrainingEvaluationInput;
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { actor, input, req } = params;
    const course = await loadVisibleCourse(actor, params.courseId);
    const raw = course.toObject();
    const already = await TrainingEvaluationModel.exists({
      courseId: course._id,
      evaluatorId: actor.objectId,
    });
    const blocked = evaluateBlockedReason(actor, raw, Boolean(already));
    if (blocked) {
      throw already ? conflict(blocked) : forbidden(blocked);
    }
    try {
      await TrainingEvaluationModel.create({
        courseId: course._id,
        evaluatorId: actor.objectId,
        overallRating: input.overallRating,
        lecturerRating: input.lecturerRating,
        contentRating: input.contentRating,
        organizationRating: input.organizationRating,
        benefitRating: input.benefitRating,
        notesAr: input.notesAr ?? null,
      });
    } catch (err) {
      if (
        err instanceof Error &&
        'code' in err &&
        (err as { code?: number }).code === 11000
      ) {
        throw conflict('انت قيمت الدورة دي قبل كده؛ التقييم مرة واحدة لكل حساب.');
      }
      throw err;
    }
    await auditCourse({
      actor,
      action: 'TRAINING_COURSE_EVALUATED',
      summaryAr: `قيّم دورة «${raw.titleAr}» (التقييم العام ${input.overallRating} من 5).`,
      course: raw,
      req,
    });
    return mapCourseToDto(actor, raw);
  }
}

/* ------------------------------ attachments ------------------------------ */

interface ValidatedTrainingFile {
  fileFormat: TrainingAttachmentFormat;
  extension: string;
  mimeType: string;
}

const PHOTO_META: Record<
  string,
  { format: TrainingAttachmentFormat; extension: string; mimeType: string }
> = {
  jpg: { format: 'JPG', extension: 'jpg', mimeType: 'image/jpeg' },
  png: { format: 'PNG', extension: 'png', mimeType: 'image/png' },
  webp: { format: 'WEBP', extension: 'webp', mimeType: 'image/webp' },
};

/** Browsers send UTF-8 filenames that busboy surfaces as latin1; restore Arabic. */
function normalizeUploadedFilename(rawFilename: string): string {
  const trimmed = rawFilename.trim();
  if (!trimmed) return 'attachment';
  const hasArabic = /[\u0600-\u06FF]/.test(trimmed);
  const isLatin1Range = [...trimmed].every((ch) => ch.charCodeAt(0) <= 0xff);
  if (!hasArabic && isLatin1Range) {
    const decoded = Buffer.from(trimmed, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD') && /[\u0600-\u06FF]/.test(decoded)) {
      return decoded.slice(0, 255);
    }
  }
  return trimmed.slice(0, 255);
}

function declaredExtension(originalFilename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(originalFilename.trim());
  return match ? match[1].toLowerCase() : '';
}

function fileConstraint(messageAr: string): AppError {
  return new AppError({
    statusCode: 400,
    code: API_ERROR_CODES.FILE_CONSTRAINT_VIOLATION,
    messageAr,
  });
}

/** Declared-name/size gate shared by direct-upload intent + complete. */
function validateDeclaredTrainingFile(params: {
  kind: TrainingAttachmentKind;
  originalFilename: string;
  byteSize: number;
}): ValidatedTrainingFile {
  const ext = declaredExtension(params.originalFilename);
  const normalized = ext === 'jpeg' ? 'jpg' : ext;
  if (params.kind === TRAINING_ATTACHMENT_KINDS.PHOTO) {
    const meta = PHOTO_META[normalized];
    if (!meta) {
      throw fileConstraint(
        'صيغة الصورة غير مسموحة؛ الصور المسموحة JPG أو PNG أو WEBP.',
      );
    }
    if (params.byteSize > TRAINING_PHOTO_MAX_MB * 1024 * 1024) {
      throw fileConstraint(
        `حجم الصورة يتجاوز الحد الأقصى المسموح (${TRAINING_PHOTO_MAX_MB} ميجابايت).`,
      );
    }
    return { fileFormat: meta.format, extension: meta.extension, mimeType: meta.mimeType };
  }
  const docMeta: Record<string, ValidatedTrainingFile> = {
    pdf: { fileFormat: 'PDF', extension: 'pdf', mimeType: 'application/pdf' },
    docx: {
      fileFormat: 'DOCX',
      extension: 'docx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    xlsx: {
      fileFormat: 'XLSX',
      extension: 'xlsx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    },
  };
  const meta = docMeta[normalized];
  if (!meta) {
    throw fileConstraint(
      'صيغة التقرير غير مسموحة؛ الصيغ المسموحة PDF أو DOCX أو XLSX.',
    );
  }
  if (params.byteSize > TRAINING_DOCUMENT_MAX_MB * 1024 * 1024) {
    throw fileConstraint(
      `حجم التقرير يتجاوز الحد الأقصى المسموح (${TRAINING_DOCUMENT_MAX_MB} ميجابايت).`,
    );
  }
  return meta;
}

/** Magic-byte validation of the real bytes (multipart + direct complete). */
async function validateTrainingFileBytes(params: {
  kind: TrainingAttachmentKind;
  buffer: Buffer;
  originalFilename: string;
}): Promise<ValidatedTrainingFile> {
  const declared = validateDeclaredTrainingFile({
    kind: params.kind,
    originalFilename: params.originalFilename,
    byteSize: params.buffer.byteLength,
  });
  if (params.buffer.byteLength === 0) {
    throw fileConstraint('الملف المرفق فارغ ولا يحتوي على بيانات.');
  }
  if (params.kind === TRAINING_ATTACHMENT_KINDS.PHOTO) {
    const detected = await fileTypeFromBuffer(params.buffer);
    const detectedExt = detected?.ext === 'jpeg' ? 'jpg' : detected?.ext;
    if (!detectedExt || detectedExt !== declared.extension) {
      throw fileConstraint(
        'تعذر التحقق من صيغة الصورة الفعلية؛ الصور المسموحة JPG أو PNG أو WEBP، ولازم الامتداد يطابق الصيغة الحقيقية.',
      );
    }
    return declared;
  }
  const validated = await validateUploadedFileBuffer({
    buffer: params.buffer,
    originalFilename: params.originalFilename,
    allowedFormats: ['PDF', 'DOCX', 'XLSX'],
    maxFileSizeMb: TRAINING_DOCUMENT_MAX_MB,
  });
  if (validated.extension !== declared.extension) {
    throw fileConstraint(
      'صيغة الملف الفعلية مختلفة عن امتداده؛ أعد رفع التقرير بالصيغة الصحيحة.',
    );
  }
  return {
    fileFormat: validated.fileFormat as TrainingAttachmentFormat,
    extension: validated.extension,
    mimeType: validated.mimeType,
  };
}

async function assertCanUploadAttachment(
  actor: AuthenticatedActor,
  courseId: string,
): Promise<TrainingCourseDocument> {
  const course = await loadVisibleCourse(actor, courseId);
  if (!canManageCourse(actor, course.toObject())) {
    throw forbidden('رفع مرفقات الدورة للي أنشأها وللمركز بس.');
  }
  return course;
}

async function registerAttachment(params: {
  actor: AuthenticatedActor;
  course: TrainingCourseDocument;
  kind: TrainingAttachmentKind;
  originalFilename: string;
  validated: ValidatedTrainingFile;
  byteSize: number;
  sha256Checksum: string;
  storageProviderName: 'LOCAL' | 'S3' | 'CLOUDINARY';
  storageKey: string;
  req: Request;
}): Promise<TrainingCourseDto> {
  const attachment = await TrainingAttachmentModel.create({
    courseId: params.course._id,
    kind: params.kind,
    originalFilename: normalizeUploadedFilename(params.originalFilename),
    fileFormat: params.validated.fileFormat,
    mimeType: params.validated.mimeType,
    byteSize: params.byteSize,
    sha256Checksum: params.sha256Checksum,
    storageProvider: params.storageProviderName,
    storageKey: params.storageKey,
    uploadedById: params.actor.objectId,
  });
  void attachment;
  await auditCourse({
    actor: params.actor,
    action: 'TRAINING_ATTACHMENT_UPLOADED',
    summaryAr: `رفع مرفق «${params.originalFilename}» على دورة «${params.course.titleAr}».`,
    course: params.course.toObject(),
    req: params.req,
  });
  return mapCourseToDto(params.actor, params.course.toObject());
}

export class TrainingAttachmentService {
  static async uploadAttachment(params: {
    actor: AuthenticatedActor;
    courseId: string;
    kind: TrainingAttachmentKind;
    file: { buffer: Buffer; originalname: string };
    req: Request;
  }): Promise<TrainingCourseDto> {
    const course = await assertCanUploadAttachment(
      params.actor,
      params.courseId,
    );
    const validated = await validateTrainingFileBytes({
      kind: params.kind,
      buffer: params.file.buffer,
      originalFilename: params.file.originalname,
    });
    const storage = getStorageProvider();
    const logicalKey = `training/${course._id.toHexString()}/${randomUUID()}.${validated.extension}`;
    const put = await storage.putBuffer(logicalKey, params.file.buffer);
    return registerAttachment({
      actor: params.actor,
      course,
      kind: params.kind,
      originalFilename: params.file.originalname,
      validated,
      byteSize: put.byteSize,
      sha256Checksum: put.sha256Checksum,
      storageProviderName: storage.providerName,
      storageKey: put.storageKey ?? logicalKey,
      req: params.req,
    });
  }

  static async createDirectUploadIntent(params: {
    actor: AuthenticatedActor;
    courseId: string;
    input: TrainingDirectUploadIntentInput;
  }): Promise<TrainingDirectUploadIntentDto> {
    const course = await assertCanUploadAttachment(
      params.actor,
      params.courseId,
    );
    const declared = validateDeclaredTrainingFile({
      kind: params.input.kind,
      originalFilename: params.input.originalFilename,
      byteSize: params.input.byteSize,
    });
    const storage = getStorageProvider();
    if (!storage.createSignedDirectUpload) {
      const cloudinaryPending =
        Boolean(process.env.VERCEL) ||
        process.env.STORAGE_DRIVER === 'cloudinary';
      throw new AppError({
        statusCode: 501,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: cloudinaryPending
          ? 'Cloudinary لسه مش مضبوط على السيرفر: الملفات الصغيرة هتترفع مؤقتًا وممكن تضيع مع إعادة النشر، والملفات الأكبر من 4.5 ميجابايت مش هتترفع لحد ما مفاتيح Cloudinary تتضاف.'
          : 'الرفع المباشر غير مفعّل على وحدة التخزين الحالية؛ هيتم الرفع بالطريقة العادية.',
      });
    }
    const logicalKey = `training/${course._id.toHexString()}/direct-${randomUUID()}.${declared.extension}`;
    const signed = await storage.createSignedDirectUpload(logicalKey);
    return {
      uploadUrl: signed.uploadUrl,
      storageKey: signed.storageKey,
      fields: signed.fields,
      expiresAt: signed.expiresAt.toISOString(),
    };
  }

  static async completeDirectUpload(params: {
    actor: AuthenticatedActor;
    courseId: string;
    input: TrainingDirectUploadCompleteInput;
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { actor, input, req } = params;
    const course = await assertCanUploadAttachment(actor, params.courseId);
    const declared = validateDeclaredTrainingFile({
      kind: input.kind,
      originalFilename: input.originalFilename,
      byteSize: input.byteSize,
    });
    const storage = getStorageProvider();
    if (!storage.verifyDirectUpload) {
      throw new AppError({
        statusCode: 501,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr: 'الرفع المباشر غير مفعّل على وحدة التخزين الحالية.',
      });
    }
    const expectedSegment = `/training/${course._id.toHexString()}/direct-`;
    if (
      !input.storageKey.includes(expectedSegment) ||
      !input.storageKey.toLowerCase().endsWith(`.${declared.extension}`)
    ) {
      throw fileConstraint(
        'بيانات إتمام الرفع لا تخص هذه الدورة؛ أعد الرفع من صفحة الدورة.',
      );
    }
    const alreadyRegistered = await TrainingAttachmentModel.exists({
      storageKey: input.storageKey,
    });
    if (alreadyRegistered) {
      throw conflict('الملف ده اتسجل قبل كده على الدورة؛ حدّث الصفحة عشان تشوفه.');
    }

    const asset = await storage.verifyDirectUpload(input.storageKey);
    const deleteAsset = () =>
      storage.deleteObject(asset.storageKey).catch(() => undefined);
    if (
      asset.byteSize !== input.byteSize ||
      asset.format !== declared.extension ||
      asset.resourceType !== 'raw'
    ) {
      await deleteAsset();
      throw fileConstraint(
        'الملف اللي وصل Cloudinary مختلف عن الملف المعلن (الحجم أو الصيغة)؛ أعد الرفع.',
      );
    }

    const hash = createHash('sha256');
    const chunks: Buffer[] = [];
    let streamedBytes = 0;
    try {
      for await (const chunk of storage.openReadStream(asset.storageKey)) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        streamedBytes += buf.byteLength;
        hash.update(buf);
        chunks.push(buf);
      }
    } catch {
      await deleteAsset();
      throw new AppError({
        statusCode: 502,
        code: API_ERROR_CODES.INTERNAL_ERROR,
        messageAr:
          'تعذر التحقق من الملف على Cloudinary بعد الرفع؛ لو الملف PDF تأكد من تفعيل Allow delivery of PDF and ZIP في إعدادات Cloudinary ثم أعد الرفع.',
      });
    }
    if (streamedBytes !== asset.byteSize) {
      await deleteAsset();
      throw fileConstraint('حجم الملف على Cloudinary غير مكتمل؛ أعد الرفع مرة أخرى.');
    }
    let validated: ValidatedTrainingFile;
    try {
      validated = await validateTrainingFileBytes({
        kind: input.kind,
        buffer: Buffer.concat(chunks),
        originalFilename: input.originalFilename,
      });
    } catch (err) {
      await deleteAsset();
      throw err;
    }

    return registerAttachment({
      actor,
      course,
      kind: input.kind,
      originalFilename: input.originalFilename,
      validated,
      byteSize: streamedBytes,
      sha256Checksum: hash.digest('hex'),
      storageProviderName: storage.providerName,
      storageKey: asset.storageKey,
      req,
    });
  }

  private static async loadAttachment(
    actor: AuthenticatedActor,
    courseId: string,
    attachmentId: string,
  ): Promise<{
    course: TrainingCourseDocument;
    attachment: TrainingAttachmentDocument;
  }> {
    const course = await loadVisibleCourse(actor, courseId);
    if (!mongoose.isValidObjectId(attachmentId)) {
      throw notFound('المرفق المطلوب غير موجود على هذه الدورة.');
    }
    const attachment = await TrainingAttachmentModel.findOne({
      _id: attachmentId,
      courseId: course._id,
    });
    if (!attachment) {
      throw notFound('المرفق المطلوب غير موجود على هذه الدورة.');
    }
    return { course, attachment };
  }

  static async getAttachmentUrl(params: {
    actor: AuthenticatedActor;
    courseId: string;
    attachmentId: string;
  }): Promise<{ url: string | null; expiresAt: string | null }> {
    const { attachment } = await this.loadAttachment(
      params.actor,
      params.courseId,
      params.attachmentId,
    );
    const storage = getStorageProviderByName(attachment.storageProvider);
    if (!storage.createSignedDownloadUrl) {
      return { url: null, expiresAt: null };
    }
    if (!(await storage.exists(attachment.storageKey))) {
      throw notFound(
        'المرفق غير متاح حاليًا على وحدة التخزين؛ لو النشر لسه من غير Cloudinary فالملفات المؤقتة ممكن تضيع مع إعادة النشر.',
      );
    }
    const signed = await storage.createSignedDownloadUrl(
      attachment.storageKey,
    );
    return signed
      ? { url: signed.url, expiresAt: signed.expiresAt.toISOString() }
      : { url: null, expiresAt: null };
  }

  static async downloadAttachment(params: {
    actor: AuthenticatedActor;
    courseId: string;
    attachmentId: string;
    res: Response;
  }): Promise<void> {
    const { attachment } = await this.loadAttachment(
      params.actor,
      params.courseId,
      params.attachmentId,
    );
    const storage = getStorageProviderByName(attachment.storageProvider);
    if (!(await storage.exists(attachment.storageKey))) {
      throw notFound(
        'المرفق غير متاح حاليًا على وحدة التخزين؛ لو النشر لسه من غير Cloudinary فالملفات المؤقتة ممكن تضيع مع إعادة النشر.',
      );
    }
    const { res } = params;
    const asciiFallback =
      attachment.originalFilename
        .replace(/[^\x20-\x7E]/g, '_')
        .replace(/["\\;]/g, '_') ||
      `training-attachment.${attachment.fileFormat.toLowerCase()}`;
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Length', String(attachment.byteSize));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(attachment.originalFilename)}`,
    );
    const stream = storage.openReadStream(attachment.storageKey);
    stream.on('error', (streamErr) => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.destroy(streamErr);
      }
    });
    stream.pipe(res);
  }

  static async deleteAttachment(params: {
    actor: AuthenticatedActor;
    courseId: string;
    attachmentId: string;
    req: Request;
  }): Promise<TrainingCourseDto> {
    const { course, attachment } = await this.loadAttachment(
      params.actor,
      params.courseId,
      params.attachmentId,
    );
    if (
      !canManageCourse(params.actor, course.toObject()) &&
      !attachment.uploadedById.equals(params.actor.objectId)
    ) {
      throw forbidden('حذف المرفق للي رفعه أو أنشأ الدورة وللمركز بس.');
    }
    await getStorageProviderByName(attachment.storageProvider)
      .deleteObject(attachment.storageKey)
      .catch(() => undefined);
    const filename = attachment.originalFilename;
    await attachment.deleteOne();
    await auditCourse({
      actor: params.actor,
      action: 'TRAINING_ATTACHMENT_DELETED',
      summaryAr: `حذف مرفق «${filename}» من دورة «${course.titleAr}».`,
      course: course.toObject(),
      req: params.req,
    });
    return mapCourseToDto(params.actor, course.toObject());
  }
}
