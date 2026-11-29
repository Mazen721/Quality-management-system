import { z } from 'zod';
import {
  NOTIFICATION_TYPE_VALUES,
  SUBMISSION_STATUS_VALUES,
} from '../enums/index.js';

export const notificationNewPayloadSchema = z.object({
  notificationId: z.string(),
  type: z.enum(NOTIFICATION_TYPE_VALUES),
  titleAr: z.string(),
  bodyAr: z.string(),
  actionPath: z.string(),
  createdAt: z.string(),
  unreadCount: z.number().int().min(0),
});

export const submissionUpdatedPayloadSchema = z.object({
  submissionId: z.string(),
  eventId: z.string(),
  facultyId: z.string(),
  programId: z.string().nullable(),
  status: z.enum(SUBMISSION_STATUS_VALUES),
  currentVersionNumber: z.number().int().min(0),
  updatedAt: z.string(),
});

export const eventUpdatedPayloadSchema = z.object({
  eventId: z.string(),
  isVisibleToUnits: z.boolean(),
  isClosed: z.boolean(),
  updatedAt: z.string(),
});

export const dashboardInvalidatePayloadSchema = z.object({
  scope: z.enum(['UNIVERSITY', 'FACULTY', 'PROGRAM']),
  facultyId: z.string().optional(),
  programId: z.string().optional(),
});

export const authSessionRevokedPayloadSchema = z.object({
  reasonAr: z.string(),
});

export type NotificationNewPayload = z.infer<
  typeof notificationNewPayloadSchema
>;
export type SubmissionUpdatedPayload = z.infer<
  typeof submissionUpdatedPayloadSchema
>;
export type EventUpdatedPayload = z.infer<typeof eventUpdatedPayloadSchema>;
export type DashboardInvalidatePayload = z.infer<
  typeof dashboardInvalidatePayloadSchema
>;
export type AuthSessionRevokedPayload = z.infer<
  typeof authSessionRevokedPayloadSchema
>;

export interface ServerToClientEvents {
  'notification:new': (payload: NotificationNewPayload) => void;
  'submission:updated': (payload: SubmissionUpdatedPayload) => void;
  'event:updated': (payload: EventUpdatedPayload) => void;
  'dashboard:invalidate': (payload: DashboardInvalidatePayload) => void;
  'auth:session_revoked': (payload: AuthSessionRevokedPayload) => void;
}
