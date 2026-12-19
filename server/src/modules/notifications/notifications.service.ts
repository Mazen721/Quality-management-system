import mongoose, { type Types } from 'mongoose';
import {
  API_ERROR_CODES,
  EMAIL_DELIVERY_STATUSES,
  NOTIFICATION_TYPES,
  POLYMORPHIC_ENTITY_TYPES,
  SUBMISSION_STATUS_LABELS_AR,
  USER_ROLES,
  type MarkAllNotificationsReadDto,
  type MarkNotificationReadDto,
  type NotificationDto,
  type NotificationType,
  type NotificationsListDto,
  type NotificationsListQuery,
  type PolymorphicEntityType,
  type SubmissionStatus,
  type UserRole,
} from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import type { AuthenticatedActor } from '../../middlewares/auth.middleware.js';
import { renderArabicNotificationEmail } from '../../providers/mail/arabic-email.templates.js';
import { getMailProvider } from '../../providers/mail/nodemailer.provider.js';
import { SocketProvider } from '../../providers/socket/socket.provider.js';
import {
  buildPaginationMeta,
  type PaginationMeta,
} from '../../utils/api-response.js';
import { AppError } from '../../utils/app-error.js';
import { EventModel } from '../events/event.model.js';
import { UserModel } from '../users/user.model.js';
import {
  NotificationModel,
  type NotificationRaw,
} from './notification.model.js';

interface RecipientUser {
  _id: Types.ObjectId;
  email: string;
  fullNameAr: string;
  role: UserRole;
}

interface DispatchNotificationRequest {
  recipients: RecipientUser[];
  type: NotificationType;
  titleAr: string;
  bodyAr: string;
  entityType: PolymorphicEntityType;
  entityId: Types.ObjectId;
  eventId: Types.ObjectId | null;
  submissionId: Types.ObjectId | null;
  actionPath: string;
}

const pendingEmailTasks = new Set<Promise<void>>();

function trackEmailTask(task: Promise<void>): void {
  pendingEmailTasks.add(task);
  void task.finally(() => {
    pendingEmailTasks.delete(task);
  });
}

function mapNotificationToDto(doc: NotificationRaw): NotificationDto {
  return {
    id: doc._id.toHexString(),
    recipientUserId: doc.recipientUserId.toHexString(),
    type: doc.type,
    titleAr: doc.titleAr,
    bodyAr: doc.bodyAr,
    entityType: doc.entityType,
    entityId: doc.entityId.toHexString(),
    eventId: doc.eventId ? doc.eventId.toHexString() : null,
    submissionId: doc.submissionId ? doc.submissionId.toHexString() : null,
    actionPath: doc.actionPath,
    isRead: doc.isRead,
    readAt: doc.readAt ? doc.readAt.toISOString() : null,
    emailStatus: doc.emailStatus,
    emailError: doc.emailError ?? null,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function getHiddenEventIds(): Promise<Types.ObjectId[]> {
  if (mongoose.connection.readyState !== 1) {
    return [];
  }
  return EventModel.distinct('_id', { isVisibleToUnits: false });
}

async function buildVisibleNotificationFilter(
  userId: Types.ObjectId,
  role: UserRole,
): Promise<Record<string, unknown>> {
  const filter: Record<string, unknown> = { recipientUserId: userId };
  if (role === USER_ROLES.CENTER_ADMIN) {
    return filter;
  }

  const hiddenEventIds = await getHiddenEventIds();
  if (hiddenEventIds.length > 0) {
    filter.$or = [
      { eventId: null },
      { eventId: { $nin: hiddenEventIds } },
    ];
  }
  return filter;
}

function deduplicateRecipients(
  users: readonly RecipientUser[],
  excludeUserId?: string,
): RecipientUser[] {
  const unique = new Map<string, RecipientUser>();
  for (const user of users) {
    const id = user._id.toHexString();
    if (excludeUserId && id === excludeUserId) {
      continue;
    }
    if (!unique.has(id)) {
      unique.set(id, user);
    }
  }
  return [...unique.values()];
}

async function findActiveCenterAdmins(): Promise<RecipientUser[]> {
  return UserModel.find({
    role: USER_ROLES.CENTER_ADMIN,
    isActive: true,
  })
    .select('_id email fullNameAr role')
    .lean<RecipientUser[]>();
}

async function findActiveFacultyDirectors(
  facultyIds: readonly Types.ObjectId[],
): Promise<RecipientUser[]> {
  if (facultyIds.length === 0) {
    return [];
  }
  return UserModel.find({
    role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
    facultyId: { $in: facultyIds },
    isActive: true,
  })
    .select('_id email fullNameAr role')
    .lean<RecipientUser[]>();
}

async function findActiveUsersByIds(
  userIds: readonly Types.ObjectId[],
): Promise<RecipientUser[]> {
  if (userIds.length === 0) {
    return [];
  }
  return UserModel.find({
    _id: { $in: userIds },
    isActive: true,
  })
    .select('_id email fullNameAr role')
    .lean<RecipientUser[]>();
}

interface UnreadAggregateRow {
  _id: Types.ObjectId;
  count: number;
}

async function aggregateUnreadCounts(
  recipients: readonly RecipientUser[],
  hiddenEventIds: readonly Types.ObjectId[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (recipients.length === 0) return counts;

  const centerAdminIds = recipients
    .filter((recipient) => recipient.role === USER_ROLES.CENTER_ADMIN)
    .map((recipient) => recipient._id);
  const otherIds = recipients
    .filter((recipient) => recipient.role !== USER_ROLES.CENTER_ADMIN)
    .map((recipient) => recipient._id);

  const aggregations: Array<Promise<UnreadAggregateRow[]>> = [];
  if (centerAdminIds.length > 0) {
    aggregations.push(
      NotificationModel.aggregate<UnreadAggregateRow>([
        {
          $match: {
            recipientUserId: { $in: centerAdminIds },
            isRead: false,
          },
        },
        { $group: { _id: '$recipientUserId', count: { $sum: 1 } } },
      ]),
    );
  }
  if (otherIds.length > 0) {
    const match: Record<string, unknown> = {
      recipientUserId: { $in: otherIds },
      isRead: false,
    };
    if (hiddenEventIds.length > 0) {
      match.$or = [
        { eventId: null },
        { eventId: { $nin: hiddenEventIds } },
      ];
    }
    aggregations.push(
      NotificationModel.aggregate<UnreadAggregateRow>([
        { $match: match },
        { $group: { _id: '$recipientUserId', count: { $sum: 1 } } },
      ]),
    );
  }

  const groups = await Promise.all(aggregations);
  for (const row of groups.flat()) {
    counts.set(row._id.toHexString(), row.count);
  }
  return counts;
}

async function deliverNotificationEmails(
  entries: Array<{
    notificationId: Types.ObjectId;
    recipient: RecipientUser;
    type: NotificationType;
    titleAr: string;
    bodyAr: string;
    actionPath: string;
  }>,
): Promise<void> {
  const mailProvider = getMailProvider();
  const baseUrl = loadEnv().CLIENT_URL.replace(/\/+$/, '');

  await Promise.allSettled(
    entries.map(async (entry) => {
      try {
        const rendered = renderArabicNotificationEmail({
          recipientNameAr: entry.recipient.fullNameAr,
          type: entry.type,
          titleAr: entry.titleAr,
          bodyAr: entry.bodyAr,
          actionUrl: `${baseUrl}${entry.actionPath}`,
        });

        const delivery = await mailProvider.sendMail({
          to: entry.recipient.email,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });

        await NotificationModel.updateOne(
          { _id: entry.notificationId },
          {
            $set: {
              emailStatus: delivery.status,
              emailError: delivery.error ?? null,
            },
          },
        );
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message.slice(0, 480) : 'فشل إرسال البريد.';
        await NotificationModel.updateOne(
          { _id: entry.notificationId },
          {
            $set: {
              emailStatus: EMAIL_DELIVERY_STATUSES.FAILED,
              emailError: errorMessage,
            },
          },
        ).catch(() => undefined);
      }
    }),
  );
}

async function dispatchNotifications(
  request: DispatchNotificationRequest,
): Promise<void> {
  if (request.recipients.length === 0 || mongoose.connection.readyState !== 1) {
    return;
  }

  const docs = await NotificationModel.insertMany(
    request.recipients.map((recipient) => ({
      recipientUserId: recipient._id,
      type: request.type,
      titleAr: request.titleAr.slice(0, 160),
      bodyAr: request.bodyAr.slice(0, 600),
      entityType: request.entityType,
      entityId: request.entityId,
      eventId: request.eventId,
      submissionId: request.submissionId,
      actionPath: request.actionPath,
      isRead: false,
      readAt: null,
      emailStatus: EMAIL_DELIVERY_STATUSES.PENDING,
      emailError: null,
    })),
  );

  // Per-recipient unread counts are only needed for live Socket.IO payloads;
  // skip them entirely when no socket server is active, and batch the
  // counters with a single $group aggregation instead of N+1 counts.
  if (SocketProvider.isSocketServerActive()) {
    const hiddenEventIds = await getHiddenEventIds();
    const unreadByRecipient = await aggregateUnreadCounts(
      request.recipients,
      hiddenEventIds,
    );
    for (const [idx, doc] of docs.entries()) {
      const recipient = request.recipients[idx];
      if (!recipient) continue;
      const recipientId = recipient._id.toHexString();
      SocketProvider.emitNotificationNew(recipientId, {
        notificationId: doc._id.toHexString(),
        type: request.type,
        titleAr: doc.titleAr,
        bodyAr: doc.bodyAr,
        actionPath: doc.actionPath,
        createdAt: doc.createdAt.toISOString(),
        unreadCount: unreadByRecipient.get(recipientId) ?? 0,
      });
    }
  }

  const emailEntries = docs.map((doc, idx) => ({
    notificationId: doc._id,
    recipient: request.recipients[idx],
    type: request.type,
    titleAr: doc.titleAr,
    bodyAr: doc.bodyAr,
    actionPath: doc.actionPath,
  }));

  if (process.env.VERCEL) {
    // Serverless instances may freeze right after the response, so a
    // fire-and-forget email task can be lost. Await delivery (SMTP
    // timeouts are short and failures are recorded, never thrown).
    await deliverNotificationEmails(emailEntries);
  } else {
    trackEmailTask(deliverNotificationEmails(emailEntries));
  }
}

export class NotificationsService {
  static async waitForPendingEmails(): Promise<void> {
    while (pendingEmailTasks.size > 0) {
      await Promise.allSettled([...pendingEmailTasks]);
    }
  }

  static async listNotifications(
    actor: AuthenticatedActor,
    query: NotificationsListQuery,
  ): Promise<{ data: NotificationsListDto; meta: PaginationMeta }> {
    const visibleFilter = await buildVisibleNotificationFilter(
      actor.objectId,
      actor.role,
    );
    const listFilter = query.unreadOnly
      ? { ...visibleFilter, isRead: false }
      : visibleFilter;
    const skip = (query.page - 1) * query.limit;

    const [docs, total, unreadCount] = await Promise.all([
      NotificationModel.find(listFilter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<NotificationRaw[]>(),
      NotificationModel.countDocuments(listFilter),
      NotificationModel.countDocuments({ ...visibleFilter, isRead: false }),
    ]);

    return {
      data: {
        items: docs.map(mapNotificationToDto),
        unreadCount,
      },
      meta: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  static async getUnreadCount(
    actor: AuthenticatedActor,
  ): Promise<{ unreadCount: number }> {
    const visibleFilter = await buildVisibleNotificationFilter(
      actor.objectId,
      actor.role,
    );
    const unreadCount = await NotificationModel.countDocuments({
      ...visibleFilter,
      isRead: false,
    });
    return { unreadCount };
  }

  static async markAsRead(
    actor: AuthenticatedActor,
    notificationId: string,
  ): Promise<MarkNotificationReadDto> {
    const notification = await NotificationModel.findOne({
      _id: notificationId,
      recipientUserId: actor.objectId,
    });

    if (!notification) {
      throw new AppError({
        statusCode: 404,
        code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
        messageAr: 'الإشعار المطلوب غير موجود.',
      });
    }

    if (actor.role !== USER_ROLES.CENTER_ADMIN && notification.eventId) {
      const eventVisible = await EventModel.exists({
        _id: notification.eventId,
        isVisibleToUnits: true,
      });
      if (!eventVisible) {
        throw new AppError({
          statusCode: 404,
          code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
          messageAr: 'الإشعار المطلوب غير موجود.',
        });
      }
    }

    if (!notification.isRead) {
      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();
    }

    const visibleFilter = await buildVisibleNotificationFilter(
      actor.objectId,
      actor.role,
    );
    const unreadCount = await NotificationModel.countDocuments({
      ...visibleFilter,
      isRead: false,
    });

    return {
      notification: mapNotificationToDto(notification.toObject()),
      unreadCount,
    };
  }

  static async markAllAsRead(
    actor: AuthenticatedActor,
  ): Promise<MarkAllNotificationsReadDto> {
    const visibleFilter = await buildVisibleNotificationFilter(
      actor.objectId,
      actor.role,
    );
    const result = await NotificationModel.updateMany(
      { ...visibleFilter, isRead: false },
      { $set: { isRead: true, readAt: new Date() } },
    );

    return {
      modifiedCount: result.modifiedCount,
      unreadCount: 0,
    };
  }

  static async notifyEventPublished(params: {
    eventId: Types.ObjectId;
    titleAr: string;
    targetedFacultyIds: readonly Types.ObjectId[];
    isVisibleToUnits: boolean;
  }): Promise<void> {
    if (!params.isVisibleToUnits || params.targetedFacultyIds.length === 0) {
      return;
    }

    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors(params.targetedFacultyIds),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.EVENT_PUBLISHED,
      titleAr: 'حدث رفع وثيقة جديد',
      bodyAr: `تم نشر حدث رفع وثيقة جديد بعنوان «${params.titleAr}» ويتطلب استيفاء التسليمات المستهدفة.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: params.eventId,
      eventId: params.eventId,
      submissionId: null,
      actionPath: `/events/${params.eventId.toHexString()}`,
    });
  }

  static async notifyVersionUploaded(params: {
    submissionId: Types.ObjectId;
    eventId: Types.ObjectId;
    eventTitleAr: string;
    versionNumber: number;
    facultyNameAr: string;
    isVisibleToUnits: boolean;
    continuingReviewerId?: string | null;
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const centerAdmins = deduplicateRecipients(await findActiveCenterAdmins());
    await dispatchNotifications({
      recipients: centerAdmins,
      type: NOTIFICATION_TYPES.VERSION_UPLOADED,
      titleAr: `رفع إصدار جديد v${params.versionNumber}`,
      bodyAr: `قامت ${params.facultyNameAr} برفع الإصدار v${params.versionNumber} للحدث «${params.eventTitleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: params.submissionId,
      eventId: params.eventId,
      submissionId: params.submissionId,
      actionPath: `/submissions/${params.submissionId.toHexString()}`,
    });

    // Reviewer continuity: when the same reviewer automatically keeps the
    // submission after a revised upload, he must learn the new version is
    // waiting for him — otherwise the hand-off is invisible from his side.
    if (params.continuingReviewerId) {
      const reviewers = deduplicateRecipients(
        await findActiveUsersByIds([
          new mongoose.Types.ObjectId(params.continuingReviewerId),
        ]),
      );
      await dispatchNotifications({
        recipients: reviewers,
        type: NOTIFICATION_TYPES.VERSION_UPLOADED,
        titleAr: `وصل إصدار جديد v${params.versionNumber} لمراجعتك`,
        bodyAr: `رفعت ${params.facultyNameAr} الإصدار v${params.versionNumber} للحدث «${params.eventTitleAr}»، وهو الآن بانتظار مراجعتك.`,
        entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
        entityId: params.submissionId,
        eventId: params.eventId,
        submissionId: params.submissionId,
        actionPath: `/submissions/${params.submissionId.toHexString()}`,
      });
    }
  }

  static async notifyReviewerAssigned(params: {
    submissionId: Types.ObjectId;
    eventId: Types.ObjectId;
    eventTitleAr: string;
    reviewerId: Types.ObjectId;
    facultyId: Types.ObjectId;
    isVisibleToUnits: boolean;
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const [reviewers, directors] = await Promise.all([
      findActiveUsersByIds([params.reviewerId]),
      findActiveFacultyDirectors([params.facultyId]),
    ]);

    const recipients = deduplicateRecipients([...reviewers, ...directors]);
    await dispatchNotifications({
      recipients,
      type: NOTIFICATION_TYPES.REVIEWER_ASSIGNED,
      titleAr: 'توجيه تسليم للمراجعة الفنية',
      bodyAr: `تم توجيه تسليم الحدث «${params.eventTitleAr}» إلى المراجع المختص لبدء المراجعة الفنية.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: params.submissionId,
      eventId: params.eventId,
      submissionId: params.submissionId,
      actionPath: `/submissions/${params.submissionId.toHexString()}`,
    });
  }

  static async notifyStatusChanged(params: {
    submissionId: Types.ObjectId;
    eventId: Types.ObjectId;
    eventTitleAr: string;
    facultyId: Types.ObjectId;
    toStatus: SubmissionStatus;
    isVisibleToUnits: boolean;
    actorId: string;
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const [centerAdmins, directors] = await Promise.all([
      findActiveCenterAdmins(),
      findActiveFacultyDirectors([params.facultyId]),
    ]);

    const recipients = deduplicateRecipients(
      [...centerAdmins, ...directors],
      params.actorId,
    );
    const statusLabelAr = SUBMISSION_STATUS_LABELS_AR[params.toStatus];

    await dispatchNotifications({
      recipients,
      type: NOTIFICATION_TYPES.STATUS_CHANGED,
      titleAr: `تحديث حالة التسليم: ${statusLabelAr}`,
      bodyAr: `تغيرت حالة تسليم الحدث «${params.eventTitleAr}» إلى «${statusLabelAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: params.submissionId,
      eventId: params.eventId,
      submissionId: params.submissionId,
      actionPath: `/submissions/${params.submissionId.toHexString()}`,
    });
  }

  static async notifyNoteAdded(params: {
    submissionId: Types.ObjectId;
    eventId: Types.ObjectId;
    eventTitleAr: string;
    facultyId: Types.ObjectId;
    assignedReviewerId: Types.ObjectId | null;
    isVisibleToUnits: boolean;
    actorId: string;
    actorNameAr: string;
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const [centerAdmins, directors, reviewers] = await Promise.all([
      findActiveCenterAdmins(),
      findActiveFacultyDirectors([params.facultyId]),
      params.assignedReviewerId
        ? findActiveUsersByIds([params.assignedReviewerId])
        : Promise.resolve([]),
    ]);

    const recipients = deduplicateRecipients(
      [...centerAdmins, ...directors, ...reviewers],
      params.actorId,
    );

    await dispatchNotifications({
      recipients,
      type: NOTIFICATION_TYPES.NOTE_ADDED,
      titleAr: 'ملاحظة جديدة على التسليم',
      bodyAr: `أضاف ${params.actorNameAr} ملاحظة متابعة جديدة على تسليم الحدث «${params.eventTitleAr}».`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: params.submissionId,
      eventId: params.eventId,
      submissionId: params.submissionId,
      actionPath: `/submissions/${params.submissionId.toHexString()}`,
    });
  }

  static async notifyFinalApproved(params: {
    submissionId: Types.ObjectId;
    eventId: Types.ObjectId;
    eventTitleAr: string;
    facultyId: Types.ObjectId;
    reviewerId: Types.ObjectId | null;
    isVisibleToUnits: boolean;
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const [directors, reviewers] = await Promise.all([
      findActiveFacultyDirectors([params.facultyId]),
      params.reviewerId
        ? findActiveUsersByIds([params.reviewerId])
        : Promise.resolve([]),
    ]);

    const recipients = deduplicateRecipients([...directors, ...reviewers]);
    await dispatchNotifications({
      recipients,
      type: NOTIFICATION_TYPES.FINAL_APPROVED,
      titleAr: 'اعتماد الوثيقة نهائياً',
      bodyAr: `تم اعتماد تسليم الحدث «${params.eventTitleAr}» نهائياً من إدارة المركز.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: params.submissionId,
      eventId: params.eventId,
      submissionId: params.submissionId,
      actionPath: `/submissions/${params.submissionId.toHexString()}`,
    });
  }

  static async notifyEventClosureChanged(params: {
    eventId: Types.ObjectId;
    titleAr: string;
    isClosed: boolean;
    isVisibleToUnits: boolean;
    targetedFacultyIds: readonly Types.ObjectId[];
    assignedReviewerIds: readonly Types.ObjectId[];
  }): Promise<void> {
    if (!params.isVisibleToUnits) {
      return;
    }

    const [directors, reviewers] = await Promise.all([
      findActiveFacultyDirectors(params.targetedFacultyIds),
      findActiveUsersByIds(params.assignedReviewerIds),
    ]);

    const recipients = deduplicateRecipients([...directors, ...reviewers]);
    const actionText = params.isClosed ? 'إغلاق' : 'إعادة فتح';

    await dispatchNotifications({
      recipients,
      type: NOTIFICATION_TYPES.EVENT_CLOSURE_CHANGED,
      titleAr: params.isClosed ? 'تم إغلاق الحدث' : 'تمت إعادة فتح الحدث',
      bodyAr: `تم ${actionText} الحدث «${params.titleAr}» من قبل إدارة المركز.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.EVENT,
      entityId: params.eventId,
      eventId: params.eventId,
      submissionId: null,
      actionPath: `/events/${params.eventId.toHexString()}`,
    });
  }

  static async notifyReviewerDeactivatedAlert(params: {
    reviewerNameAr: string;
    flaggedSubmissions: ReadonlyArray<{
      submissionId: Types.ObjectId;
      eventId: Types.ObjectId;
    }>;
  }): Promise<void> {
    if (params.flaggedSubmissions.length === 0) {
      return;
    }

    const visibleEventIds = await EventModel.distinct('_id', {
      _id: { $in: params.flaggedSubmissions.map((s) => s.eventId) },
      isVisibleToUnits: true,
    });
    const visibleSet = new Set(visibleEventIds.map((id) => id.toHexString()));
    const visibleFlagged = params.flaggedSubmissions.filter((item) =>
      visibleSet.has(item.eventId.toHexString()),
    );

    if (visibleFlagged.length === 0) {
      return;
    }

    const centerAdmins = deduplicateRecipients(await findActiveCenterAdmins());
    const first = visibleFlagged[0];
    const actionPath =
      visibleFlagged.length === 1
        ? `/submissions/${first.submissionId.toHexString()}`
        : '/submissions?requiresReviewerReassignment=true';

    await dispatchNotifications({
      recipients: centerAdmins,
      type: NOTIFICATION_TYPES.REVIEWER_DEACTIVATED_ALERT,
      titleAr: 'تنبيه إعادة توجيه مراجع',
      bodyAr: `تم إيقاف المراجع «${params.reviewerNameAr}» ولديه ${visibleFlagged.length} تسليمات تحت المراجعة تتطلب إعادة التوجيه لمراجع نشط.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.SUBMISSION,
      entityId: first.submissionId,
      eventId: first.eventId,
      submissionId: visibleFlagged.length === 1 ? first.submissionId : null,
      actionPath,
    });
  }

  // ---- 002-simplify-checklist notifications ----

  static async notifyChecklistUploaded(params: {
    slotId: Types.ObjectId;
    facultyId: Types.ObjectId;
    facultyNameAr: string;
    itemTitleAr: string;
    versionNumber: number;
  }): Promise<void> {
    const centerAdmins = deduplicateRecipients(await findActiveCenterAdmins());
    await dispatchNotifications({
      recipients: centerAdmins,
      type: NOTIFICATION_TYPES.VERSION_UPLOADED,
      titleAr: 'ملف جديد مستني المراجعة',
      bodyAr: `رفعت ${params.facultyNameAr} ملف «${params.itemTitleAr}» (إصدار ${params.versionNumber}) وهو الآن بانتظار مراجعة المركز.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: params.slotId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  static async notifyChecklistApproved(params: {
    slotId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors([params.facultyId]),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.CHECKLIST_SLOT_APPROVED,
      titleAr: 'تم اعتماد بند في ملف الكلية',
      bodyAr: `اعتمد المركز بند «${params.itemTitleAr}» في ملف كليتكم.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: params.slotId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  static async notifyChecklistModificationRequested(params: {
    slotId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
    noteAr: string;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors([params.facultyId]),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.CHECKLIST_MODIFICATION_REQUESTED,
      titleAr: 'المركز طلب تعديل بند في ملف الكلية',
      bodyAr: `طلب المركز تعديل بند «${params.itemTitleAr}»: ${params.noteAr}`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
      entityId: params.slotId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  static async notifyChecklistItemsChanged(params: {
    itemId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
    changeAr: string;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors([params.facultyId]),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.CHECKLIST_ITEMS_CHANGED,
      titleAr: 'المركز عدّل بنود ملف الكلية',
      bodyAr: `${params.changeAr}: «${params.itemTitleAr}». افتح ملف الكلية عشان تشوف البنود الحالية ونسبتكم بعد التعديل.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_ITEM,
      entityId: params.itemId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  static async notifyChecklistDeadlineChanged(params: {
    itemId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
    /** Arabic change sentence, e.g. set/changed/cleared with the date. */
    changeAr: string;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors([params.facultyId]),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.CHECKLIST_DEADLINE_CHANGED,
      titleAr: 'المركز عدّل الموعد النهائي لبند',
      bodyAr: `${params.changeAr}: «${params.itemTitleAr}». افتح ملف الكلية عشان تشوف البند وحالته.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_ITEM,
      entityId: params.itemId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  static async notifyChecklistDeadlineReminder(params: {
    itemId: Types.ObjectId;
    facultyId: Types.ObjectId;
    itemTitleAr: string;
    bodyAr: string;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      await findActiveFacultyDirectors([params.facultyId]),
    );
    await dispatchNotifications({
      recipients: directors,
      type: NOTIFICATION_TYPES.CHECKLIST_DEADLINE_REMINDER,
      titleAr: 'تذكير بموعد نهائي لبند في ملف الكلية',
      bodyAr: params.bodyAr,
      entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_ITEM,
      entityId: params.itemId,
      eventId: null,
      submissionId: null,
      actionPath: `/faculties/${params.facultyId.toHexString()}`,
    });
  }

  // ---- 003-training notifications ----

  static async notifyTrainingCoursePublished(params: {
    courseId: Types.ObjectId;
    titleAr: string;
    /** Null = university-wide (every faculty manager). */
    targetFacultyIds: Types.ObjectId[] | null;
    creatorId: string;
    creatorIsCentre: boolean;
  }): Promise<void> {
    const directors = deduplicateRecipients(
      params.targetFacultyIds === null
        ? await UserModel.find({
            role: USER_ROLES.FACULTY_UNIT_DIRECTOR,
            isActive: true,
          })
            .select('_id email fullNameAr role')
            .lean<RecipientUser[]>()
        : await findActiveFacultyDirectors(params.targetFacultyIds),
      params.creatorId,
    );
    const centreAdmins = params.creatorIsCentre
      ? []
      : deduplicateRecipients(
          await findActiveCenterAdmins(),
          params.creatorId,
        );
    await dispatchNotifications({
      recipients: [...directors, ...centreAdmins],
      type: NOTIFICATION_TYPES.TRAINING_COURSE_PUBLISHED,
      titleAr: 'دورة تدريبية جديدة',
      bodyAr: `اتنشرت دورة تدريبية جديدة بعنوان «${params.titleAr}»؛ افتح قسم التدريب عشان تشوف التفاصيل.`,
      entityType: POLYMORPHIC_ENTITY_TYPES.TRAINING_COURSE,
      entityId: params.courseId,
      eventId: null,
      submissionId: null,
      actionPath: `/training/${params.courseId.toHexString()}`,
    });
  }
}
