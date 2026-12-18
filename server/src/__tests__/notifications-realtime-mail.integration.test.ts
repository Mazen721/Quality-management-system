import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import {
  ALLOWED_FILE_FORMATS,
  EMAIL_DELIVERY_STATUSES,
  EVENT_PRIORITIES,
  EVENT_SCOPES,
  NOTIFICATION_TYPES,
  SUBMISSION_STATUSES,
  type EventDetailDto,
  type EventUpdatedPayload,
  type NotificationNewPayload,
  type ServerToClientEvents,
  type SubmissionDetailDto,
  type SubmissionUpdatedPayload,
} from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import { NotificationModel } from '../modules/notifications/notification.model.js';
import { NotificationsService } from '../modules/notifications/notifications.service.js';
import { UserModel } from '../modules/users/user.model.js';
import type {
  IMailProvider,
  SendMailRequest,
} from '../providers/mail/mail.interface.js';
import { setMailProviderForTests } from '../providers/mail/nodemailer.provider.js';
import {
  closeSocketServer,
  initSocketServer,
} from '../providers/socket/socket.provider.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function buildMinimalPdfBuffer(tag = 'v1'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

async function connectTestSocket(
  socketUrl: string,
  token: string,
): Promise<Socket<ServerToClientEvents>> {
  const socket: Socket<ServerToClientEvents> = createSocketClient(socketUrl, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Socket connection timed out'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return socket;
}

function waitForSocketEvent<K extends keyof ServerToClientEvents>(
  socket: Socket<ServerToClientEvents>,
  eventName: K,
  timeoutMs = 5000,
  predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean,
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler as never);
      reject(new Error(`Timed out waiting for socket event ${String(eventName)}`));
    }, timeoutMs);
    const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
      // Notification dispatch is intentionally asynchronous (it must never
      // block the action that triggered it), so an earlier action's
      // notification may arrive after a later action was performed. Waits
      // that assert a specific notification type must skip non-matching
      // payloads instead of assuming cross-action delivery ordering.
      if (predicate && !predicate(payload)) {
        return;
      }
      clearTimeout(timer);
      socket.off(eventName, handler as never);
      resolve(payload);
    };
    socket.on(eventName, handler as never);
  });
}

describe('Phase 5 integration: Socket.io real-time notifications, 8 FR-035 triggers, hidden-event suppression, and non-blocking SMTP', () => {
  let mongod: MongoMemoryServer;
  let app: Express;
  let httpServer: http.Server;
  let socketUrl: string;
  let tempStorageDir: string;
  const openSockets: Array<Socket<ServerToClientEvents>> = [];

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/demo-login')
      .send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  async function trackSocket(token: string): Promise<Socket<ServerToClientEvents>> {
    const sock = await connectTestSocket(socketUrl, token);
    openSockets.push(sock);
    return sock;
  }

  beforeAll(async () => {
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qms-phase5-'));
    process.env.STORAGE_LOCAL_DIR = tempStorageDir;
    process.env.ENABLE_DEMO_LOGIN = 'true';
    process.env.SMTP_ENABLED = 'false';

    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());

    app = createApp();
    httpServer = http.createServer(app);
    await initSocketServer(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    socketUrl = `http://127.0.0.1:${addr.port}`;
  }, 60_000);

  afterEach(async () => {
    for (const sock of openSockets.splice(0)) {
      sock.disconnect();
    }
    setMailProviderForTests(null);
    await NotificationsService.waitForPendingEmails();
  });

  afterAll(async () => {
    await closeSocketServer();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await mongoose.disconnect();
    await mongod.stop();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
    await seedInstitutionalData();
  });

  it.each([
    { label: 'missing token', token: '' },
    { label: 'invalid JWT', token: 'not-a-valid-jwt' },
  ])('rejects Socket.io handshake on $label', async ({ token }) => {
    await expect(connectTestSocket(socketUrl, token)).rejects.toThrow(
      'انتهت صلاحية الجلسة أو تم تعطيل الحساب',
    );
  });

  it('rejects Socket.io handshake for a deactivated user token', async () => {
    const adminToken = await demoSignIn('admin@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');
    const reviewer = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).orFail();

    const deactivateRes = await request(app)
      .patch(`/api/users/${reviewer._id.toHexString()}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);

    await expect(connectTestSocket(socketUrl, reviewerToken)).rejects.toThrow(
      'انتهت صلاحية الجلسة أو تم تعطيل الحساب',
    );
  });

  it('suppresses notifications and unit socket broadcasts for hidden Events and filters hidden-event notifications on REST', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();

    const centerSocket = await trackSocket(centerToken);
    const engSocket = await trackSocket(engDirectorToken);

    const engEventReceived: EventUpdatedPayload[] = [];
    engSocket.on('event:updated', (payload) => engEventReceived.push(payload));

    const centerEventPromise = waitForSocketEvent(centerSocket, 'event:updated');

    const hiddenEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث داخلي مخفي للمركز',
        documentCategoryAr: 'توصيف المقررات',
        descriptionAr: 'مسودة حدث مخفية عن الوحدات والمراجعين',
        dueDate: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: false,
      });
    expect(hiddenEventRes.status).toBe(201);
    const hiddenEvent = hiddenEventRes.body.data as EventDetailDto;

    const centerPayload = await centerEventPromise;
    expect(centerPayload.eventId).toBe(hiddenEvent.id);
    expect(centerPayload.isVisibleToUnits).toBe(false);

    // Close hidden event — should still emit nothing to unit socket or create unit notifications
    const closeHiddenRes = await request(app)
      .patch(`/api/events/${hiddenEvent.id}/closure`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isClosed: true });
    expect(closeHiddenRes.status).toBe(200);

    await new Promise((r) => setTimeout(r, 100));
    expect(engEventReceived).toHaveLength(0);
    expect(await NotificationModel.countDocuments({})).toBe(0);

    // Publish hidden event -> visible, then hide it again (true -> false)
    const publishRes = await request(app)
      .patch(`/api/events/${hiddenEvent.id}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: true });
    expect(publishRes.status).toBe(200);

    const beforeHideList = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(beforeHideList.status).toBe(200);
    expect(beforeHideList.body.data.unreadCount).toBe(1);
    const createdNotificationId = beforeHideList.body.data.items[0].id as string;

    const hidePromise = waitForSocketEvent(engSocket, 'event:updated');
    const hideRes = await request(app)
      .patch(`/api/events/${hiddenEvent.id}/visibility`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isVisibleToUnits: false });
    expect(hideRes.status).toBe(200);
    const hidePayload = await hidePromise;
    expect(hidePayload.isVisibleToUnits).toBe(false);

    const afterHideList = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(afterHideList.status).toBe(200);
    expect(afterHideList.body.data.items).toHaveLength(0);
    expect(afterHideList.body.data.unreadCount).toBe(0);

    const readHiddenRes = await request(app)
      .patch(`/api/notifications/${createdNotificationId}/read`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(readHiddenRes.status).toBe(404);
  });

  it('delivers all 8 FR-035 notifications, live socket invalidations, read/read-all controls, and reviewer deactivation session revocation', async () => {
    const adminToken = await demoSignIn('admin@mnu.edu.eg');
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engDirectorToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const medDirectorToken = await demoSignIn('med.quality@mnu.edu.eg');
    const reviewerToken = await demoSignIn('reviewer1@mnu.edu.eg');

    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const reviewer = await UserModel.findOne({
      email: 'reviewer1@mnu.edu.eg',
    }).orFail();

    const centerSocket = await trackSocket(centerToken);
    const engSocket = await trackSocket(engDirectorToken);
    const medSocket = await trackSocket(medDirectorToken);
    const reviewerSocket = await trackSocket(reviewerToken);

    const medNotifications: NotificationNewPayload[] = [];
    medSocket.on('notification:new', (p) => medNotifications.push(p));

    // 1. EVENT_PUBLISHED -> engDirector receives notification:new
    const engPublishedPromise = waitForSocketEvent(
      engSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.EVENT_PUBLISHED,
    );
    const createEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث اعتماد كلية الهندسة',
        documentCategoryAr: 'الدراسة الذاتية',
        descriptionAr: 'رفع الدراسة الذاتية المعتمدة',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.URGENT,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: true,
      });
    expect(createEventRes.status).toBe(201);
    const eventDetail = createEventRes.body.data as EventDetailDto;
    const submissionId = eventDetail.submissions[0].id;

    const publishedNotif = await engPublishedPromise;
    expect(publishedNotif.type).toBe(NOTIFICATION_TYPES.EVENT_PUBLISHED);
    expect(publishedNotif.actionPath).toBe(`/events/${eventDetail.id}`);

    // 2. VERSION_UPLOADED -> centerAdmin receives notification:new & submission:updated
    const centerUploadNotifPromise = waitForSocketEvent(
      centerSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.VERSION_UPLOADED,
    );
    const centerSubUpdatePromise = waitForSocketEvent(
      centerSocket,
      'submission:updated',
    );
    const uploadRes = await request(app)
      .post(`/api/submissions/${submissionId}/versions`)
      .set('Authorization', `Bearer ${engDirectorToken}`)
      .field('uploadNoteAr', 'تم رفع الدراسة الذاتية للإصدار الأول.')
      .attach('file', buildMinimalPdfBuffer('v1'), {
        filename: 'self-study.pdf',
        contentType: 'application/pdf',
      });
    expect(uploadRes.status).toBe(201);
    const uploadNotif = await centerUploadNotifPromise;
    const subUpdate = (await centerSubUpdatePromise) as SubmissionUpdatedPayload;
    expect(uploadNotif.type).toBe(NOTIFICATION_TYPES.VERSION_UPLOADED);
    expect(subUpdate.submissionId).toBe(submissionId);
    expect(subUpdate.status).toBe(SUBMISSION_STATUSES.UPLOADED_READY);

    // 3. REVIEWER_ASSIGNED -> reviewer + engDirector receive notification:new
    const reviewerAssignPromise = waitForSocketEvent(
      reviewerSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.REVIEWER_ASSIGNED,
    );
    const assignRes = await request(app)
      .patch(`/api/submissions/${submissionId}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        reviewerId: reviewer._id.toHexString(),
        noteAr: 'برجاء المراجعة الفنية.',
      });
    expect(assignRes.status).toBe(200);
    const assignNotif = await reviewerAssignPromise;
    expect(assignNotif.type).toBe(NOTIFICATION_TYPES.REVIEWER_ASSIGNED);

    // 4. NOTE_ADDED -> counterparts notified (reviewer added, so center & engDirector notified)
    const engNotePromise = waitForSocketEvent(
      engSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.NOTE_ADDED,
    );
    const noteRes = await request(app)
      .post(`/api/submissions/${submissionId}/notes`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ contentAr: 'يرجى التأكد من ترقيم الملاحق.' });
    expect(noteRes.status).toBe(201);
    const noteNotif = await engNotePromise;
    expect(noteNotif.type).toBe(NOTIFICATION_TYPES.NOTE_ADDED);

    // 5. STATUS_CHANGED (REVIEWED) -> centerAdmin & engDirector notified
    const centerReviewedPromise = waitForSocketEvent(
      centerSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.STATUS_CHANGED,
    );
    const reviewRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .send({ toStatus: SUBMISSION_STATUSES.REVIEWED });
    expect(reviewRes.status).toBe(200);
    expect((await centerReviewedPromise).type).toBe(
      NOTIFICATION_TYPES.STATUS_CHANGED,
    );

    // 6. FINAL_APPROVED -> engDirector & reviewer notified
    const reviewerFinalPromise = waitForSocketEvent(
      reviewerSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.FINAL_APPROVED,
    );
    const approveRes = await request(app)
      .patch(`/api/submissions/${submissionId}/status`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ toStatus: SUBMISSION_STATUSES.FINALLY_APPROVED });
    expect(approveRes.status).toBe(200);
    expect((await reviewerFinalPromise).type).toBe(
      NOTIFICATION_TYPES.FINAL_APPROVED,
    );

    // 7. EVENT_CLOSURE_CHANGED -> engDirector & assigned reviewer notified
    const engClosePromise = waitForSocketEvent(
      engSocket,
      'notification:new',
      5000,
      (payload) => payload.type === NOTIFICATION_TYPES.EVENT_CLOSURE_CHANGED,
    );
    const closeRes = await request(app)
      .patch(`/api/events/${eventDetail.id}/closure`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ isClosed: true, reasonAr: 'انتهاء فترة التقديم.' });
    expect(closeRes.status).toBe(200);
    expect((await engClosePromise).type).toBe(
      NOTIFICATION_TYPES.EVENT_CLOSURE_CHANGED,
    );

    // Unrelated faculty director received zero notifications
    expect(medNotifications).toHaveLength(0);

    // Mark single & mark all as read for engDirector
    const listBefore = await request(app)
      .get('/api/notifications?unreadOnly=true')
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(listBefore.status).toBe(200);
    const initialUnread = listBefore.body.data.unreadCount as number;
    expect(initialUnread).toBeGreaterThanOrEqual(4);
    const firstId = listBefore.body.data.items[0].id as string;

    // Cross-user read attempt denied with 404
    const crossRead = await request(app)
      .patch(`/api/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${medDirectorToken}`);
    expect(crossRead.status).toBe(404);

    const markOneRes = await request(app)
      .patch(`/api/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(markOneRes.status).toBe(200);
    expect(markOneRes.body.data.notification.isRead).toBe(true);
    expect(markOneRes.body.data.unreadCount).toBe(initialUnread - 1);

    const markAllRes = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${engDirectorToken}`);
    expect(markAllRes.status).toBe(200);
    expect(markAllRes.body.data.unreadCount).toBe(0);

    // 8. REVIEWER_DEACTIVATED_ALERT + auth:session_revoked
    // Create a second active submission assigned to reviewer1
    const secondEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث تقييم المقررات',
        documentCategoryAr: 'توصيف المقررات',
        descriptionAr: 'توصيف مقررات الهندسة',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.IMPORTANT,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 10,
        isVisibleToUnits: true,
      });
    const secondSubId = (secondEventRes.body.data as EventDetailDto)
      .submissions[0].id;

    await request(app)
      .post(`/api/submissions/${secondSubId}/versions`)
      .set('Authorization', `Bearer ${engDirectorToken}`)
      .attach('file', buildMinimalPdfBuffer('v1-second'), {
        filename: 'courses.pdf',
        contentType: 'application/pdf',
      });

    const assignSecondRes = await request(app)
      .patch(`/api/submissions/${secondSubId}/assign-reviewer`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ reviewerId: reviewer._id.toHexString() });
    expect((assignSecondRes.body.data as SubmissionDetailDto).status).toBe(
      SUBMISSION_STATUSES.UNDER_REVIEW,
    );

    const revokedPromise = waitForSocketEvent(
      reviewerSocket,
      'auth:session_revoked',
    );
    const centerAlertPromise = waitForSocketEvent(
      centerSocket,
      'notification:new',
      5000,
      (payload) =>
        payload.type === NOTIFICATION_TYPES.REVIEWER_DEACTIVATED_ALERT,
    );

    const deactivateRes = await request(app)
      .patch(`/api/users/${reviewer._id.toHexString()}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);

    const revokedPayload = await revokedPromise;
    expect(revokedPayload.reasonAr).toContain('إنهاء الجلسة');
    const centerAlert = await centerAlertPromise;
    expect(centerAlert.type).toBe(
      NOTIFICATION_TYPES.REVIEWER_DEACTIVATED_ALERT,
    );
  });

  it('persists SKIPPED, FAILED, and SENT emailStatus asynchronously without blocking primary HTTP commits', async () => {
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const engFaculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();

    // Case 1: SMTP_ENABLED=false -> SKIPPED
    const skipRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث اختبار تعطيل البريد',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'اختبار حالة SKIPPED',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 5,
        isVisibleToUnits: true,
      });
    expect(skipRes.status).toBe(201);
    await NotificationsService.waitForPendingEmails();

    const skippedNotif = await NotificationModel.findOne({
      eventId: (skipRes.body.data as EventDetailDto).id,
    }).orFail();
    expect(skippedNotif.emailStatus).toBe(EMAIL_DELIVERY_STATUSES.SKIPPED);

    // Case 2: Failing external SMTP boundary -> non-blocking 201 + emailStatus = FAILED
    const failingMailProvider: IMailProvider = {
      async sendMail() {
        return {
          status: 'FAILED',
          error: 'ECONNREFUSED 127.0.0.1:2525',
        };
      },
    };
    setMailProviderForTests(failingMailProvider);

    const failRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث اختبار تعطل البريد',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'اختبار حالة FAILED بدون تعطيل المعاملة',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 5,
        isVisibleToUnits: true,
      });
    expect(failRes.status).toBe(201);
    await NotificationsService.waitForPendingEmails();

    const failedNotif = await NotificationModel.findOne({
      eventId: (failRes.body.data as EventDetailDto).id,
    }).orFail();
    expect(failedNotif.emailStatus).toBe(EMAIL_DELIVERY_STATUSES.FAILED);
    expect(failedNotif.emailError).toContain('ECONNREFUSED');

    // Case 3: Succeeding external SMTP boundary -> RTL Arabic HTML + emailStatus = SENT
    const sentPayloads: SendMailRequest[] = [];
    const succeedingMailProvider: IMailProvider = {
      async sendMail(mail) {
        sentPayloads.push(mail);
        return { status: 'SENT' };
      },
    };
    setMailProviderForTests(succeedingMailProvider);

    const sentRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${centerToken}`)
      .send({
        titleAr: 'حدث اختبار نجاح البريد',
        documentCategoryAr: 'خطة التحسين',
        descriptionAr: 'اختبار حالة SENT بالعربية',
        dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        priority: EVENT_PRIORITIES.NORMAL,
        scope: EVENT_SCOPES.SINGLE_FACULTY,
        targetFacultyId: engFaculty._id.toHexString(),
        allowedFormats: [ALLOWED_FILE_FORMATS.PDF],
        maxFileSizeMb: 5,
        isVisibleToUnits: true,
      });
    expect(sentRes.status).toBe(201);
    await NotificationsService.waitForPendingEmails();

    const sentNotif = await NotificationModel.findOne({
      eventId: (sentRes.body.data as EventDetailDto).id,
    }).orFail();
    expect(sentNotif.emailStatus).toBe(EMAIL_DELIVERY_STATUSES.SENT);
    expect(sentPayloads).toHaveLength(1);
    expect(sentPayloads[0].html).toContain('dir="rtl"');
    expect(sentPayloads[0].html).toContain('lang="ar"');
    expect(sentPayloads[0].subject).toContain('حدث رفع وثيقة جديد');
  });
});
