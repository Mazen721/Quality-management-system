import mongoose, { Types } from 'mongoose';
import { logger } from '../../utils/logger.js';
import {
  AuditService,
  type RecordAuditParams,
} from '../audit/audit.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OutboxJobModel } from './outbox.model.js';

export type OutboxJobInput =
  | { kind: 'audit'; payload: Record<string, unknown> }
  | {
      kind: 'notify-checklist-uploaded';
      payload: {
        slotId: string;
        facultyId: string;
        facultyNameAr: string;
        itemTitleAr: string;
        versionNumber: number;
      };
    }
  | {
      kind: 'notify-checklist-approved';
      payload: { slotId: string; facultyId: string; itemTitleAr: string };
    }
  | {
      kind: 'notify-checklist-modification';
      payload: {
        slotId: string;
        facultyId: string;
        itemTitleAr: string;
        noteAr: string;
      };
    }
  | {
      kind: 'notify-checklist-items-changed';
      payload: {
        itemId: string;
        facultyId: string;
        itemTitleAr: string;
        changeAr: string;
      };
    }
  | {
      kind: 'notify-checklist-deadline-changed';
      payload: {
        itemId: string;
        facultyId: string;
        itemTitleAr: string;
        changeAr: string;
      };
    }
  | {
      kind: 'notify-training-published';
      payload: {
        courseId: string;
        titleAr: string;
        targetFacultyIds: string[] | null;
        creatorId: string;
        creatorIsCentre: boolean;
      };
    };

/** Serialize an audit record request into a durable outbox job. */
export function auditOutboxJob(params: RecordAuditParams): OutboxJobInput {
  const ipAddress =
    params.requestMeta?.ipAddress ??
    params.req?.ip ??
    params.req?.socket?.remoteAddress ??
    'system';
  const userAgent = (
    params.requestMeta?.userAgent ??
    params.req?.get('user-agent') ??
    'system'
  ).slice(0, 500);
  return {
    kind: 'audit',
    payload: {
      actor: {
        id: params.actor.id ? String(params.actor.id) : null,
        email: params.actor.email,
        fullNameAr: params.actor.fullNameAr,
        role: params.actor.role,
        jobTitleAr: params.actor.jobTitleAr,
      },
      action: params.action,
      summaryAr: params.summaryAr,
      entityType: params.entityType,
      entityId: String(params.entityId),
      facultyId: params.facultyId ? String(params.facultyId) : null,
      beforeState: params.beforeState ?? null,
      afterState: params.afterState ?? null,
      requestMeta: { ipAddress, userAgent },
    },
  };
}

const MAX_ATTEMPTS = 5;
const CLAIM_LEASE_MS = 2 * 60 * 1000;
const DRAIN_BATCH = 20;

let drainPromise: Promise<void> | null = null;
let lastOpportunisticDrainAt = 0;

async function executeJob(job: {
  kind: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const p = job.payload;
  switch (job.kind) {
    case 'audit':
      await AuditService.record(
        p as unknown as RecordAuditParams,
      );
      return;
    case 'notify-checklist-uploaded':
      await NotificationsService.notifyChecklistUploaded({
        slotId: new Types.ObjectId(p.slotId as string),
        facultyId: new Types.ObjectId(p.facultyId as string),
        facultyNameAr: p.facultyNameAr as string,
        itemTitleAr: p.itemTitleAr as string,
        versionNumber: p.versionNumber as number,
      });
      return;
    case 'notify-checklist-approved':
      await NotificationsService.notifyChecklistApproved({
        slotId: new Types.ObjectId(p.slotId as string),
        facultyId: new Types.ObjectId(p.facultyId as string),
        itemTitleAr: p.itemTitleAr as string,
      });
      return;
    case 'notify-checklist-modification':
      await NotificationsService.notifyChecklistModificationRequested({
        slotId: new Types.ObjectId(p.slotId as string),
        facultyId: new Types.ObjectId(p.facultyId as string),
        itemTitleAr: p.itemTitleAr as string,
        noteAr: p.noteAr as string,
      });
      return;
    case 'notify-checklist-items-changed':
      await NotificationsService.notifyChecklistItemsChanged({
        itemId: new Types.ObjectId(p.itemId as string),
        facultyId: new Types.ObjectId(p.facultyId as string),
        itemTitleAr: p.itemTitleAr as string,
        changeAr: p.changeAr as string,
      });
      return;
    case 'notify-checklist-deadline-changed':
      await NotificationsService.notifyChecklistDeadlineChanged({
        itemId: new Types.ObjectId(p.itemId as string),
        facultyId: new Types.ObjectId(p.facultyId as string),
        itemTitleAr: p.itemTitleAr as string,
        changeAr: p.changeAr as string,
      });
      return;
    case 'notify-training-published':
      await NotificationsService.notifyTrainingCoursePublished({
        courseId: new Types.ObjectId(p.courseId as string),
        titleAr: p.titleAr as string,
        targetFacultyIds:
          p.targetFacultyIds === null
            ? null
            : (p.targetFacultyIds as string[]).map(
                (id) => new Types.ObjectId(id),
              ),
        creatorId: p.creatorId as string,
        creatorIsCentre: p.creatorIsCentre as boolean,
      });
      return;
    default:
      throw new Error(`Unknown outbox job kind: ${job.kind}`);
  }
}

async function drainOnce(): Promise<void> {
  for (let i = 0; i < DRAIN_BATCH; i += 1) {
    const staleBefore = new Date(Date.now() - CLAIM_LEASE_MS);
    const job = await OutboxJobModel.findOneAndUpdate(
      {
        $or: [
          { status: 'pending' },
          { status: 'processing', claimedAt: { $lt: staleBefore } },
        ],
        attempts: { $lt: MAX_ATTEMPTS },
      },
      {
        $set: { status: 'processing', claimedAt: new Date() },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' },
    ).lean();
    if (!job) return;
    try {
      await executeJob({
        kind: job.kind,
        payload: job.payload as Record<string, unknown>,
      });
      await OutboxJobModel.updateOne(
        { _id: job._id },
        { $set: { status: 'done', lastError: null } },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error('outbox job failed', {
        kind: job.kind,
        attempts: job.attempts,
        error: message,
      });
      await OutboxJobModel.updateOne(
        { _id: job._id },
        {
          $set: {
            status: job.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending',
            lastError: message.slice(0, 480),
          },
        },
      ).catch(() => undefined);
      // Avoid a tight retry loop inside one drain; the next drain retries.
      return;
    }
  }
}

/** Drain pending jobs in the background; never throws to the caller. */
export function scheduleOutboxDrain(): void {
  if (drainPromise || mongoose.connection.readyState !== 1) return;
  drainPromise = drainOnce()
    .catch((err: unknown) => {
      logger.error('outbox drain failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    })
    .finally(() => {
      drainPromise = null;
    });
}

/**
 * Called from request middleware: if a previous serverless instance froze
 * with jobs pending, a later request picks them up. Throttled so steady
 * traffic does not hammer the collection.
 */
export function maybeDrainOutbox(): void {
  const now = Date.now();
  if (now - lastOpportunisticDrainAt < 5_000) return;
  lastOpportunisticDrainAt = now;
  scheduleOutboxDrain();
}

/**
 * Persist side-effect jobs after the core save and return immediately.
 * Enqueue failure is logged and the jobs run best-effort in-process —
 * the user's already-succeeded action never turns into an error.
 */
export async function enqueueOutboxJobs(
  jobs: readonly OutboxJobInput[],
): Promise<void> {
  if (jobs.length === 0) return;
  try {
    await OutboxJobModel.insertMany(
      jobs.map((job) => ({ kind: job.kind, payload: job.payload })),
    );
  } catch (err) {
    logger.error('outbox enqueue failed; running jobs in-process', {
      error: err instanceof Error ? err.message : String(err),
    });
    for (const job of jobs) {
      void executeJob({
        kind: job.kind,
        payload: job.payload as Record<string, unknown>,
      }).catch((jobErr: unknown) => {
        logger.error('outbox fallback job failed', {
          kind: job.kind,
          error: jobErr instanceof Error ? jobErr.message : String(jobErr),
        });
      });
    }
    return;
  }
  scheduleOutboxDrain();
}

/** Test/shutdown helper: drain until no pending/processing jobs remain. */
export async function waitForOutboxIdle(
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    scheduleOutboxDrain();
    if (drainPromise) await drainPromise;
    const remaining = await OutboxJobModel.countDocuments({
      status: { $in: ['pending', 'processing'] },
      attempts: { $lt: MAX_ATTEMPTS },
    });
    if (remaining === 0) return;
    if (Date.now() > deadline) {
      throw new Error(`outbox did not drain (${remaining} jobs left)`);
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
