import type { Types } from 'mongoose';
import {
  CHECKLIST_STATUSES,
  checklistDeadlineDaysRemaining,
} from '@qms/shared';
import { logger } from '../../utils/logger.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  ChecklistItemModel,
  type ChecklistItemRaw,
} from './checklist-item.model.js';
import { ChecklistReminderLogModel } from './checklist-reminder-log.model.js';
import { ChecklistSlotModel } from './checklist-slot.model.js';

/**
 * Deadline reminders without cron (extras round): relevant reads call
 * this sweep, which claims each due reminder in the dedupe ledger
 * before notifying, so repeated reads never duplicate a reminder.
 * Only items that still have a MISSING or NEEDS_MODIFICATION slot
 * remind — waiting-review and approved slots never alarm the faculty.
 */

export type ChecklistReminderKind = '7d' | '1d' | 'overdue';

export function reminderKindForDaysRemaining(
  daysRemaining: number,
): ChecklistReminderKind | null {
  if (daysRemaining < 0) return 'overdue';
  if (daysRemaining <= 1) return '1d';
  if (daysRemaining <= 7) return '7d';
  return null;
}

function formatDeadlineAr(deadlineAt: Date): string {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(deadlineAt);
}

function reminderBodyAr(params: {
  kind: ChecklistReminderKind;
  itemTitleAr: string;
  deadlineAt: Date;
  daysRemaining: number;
  pendingSlotCount: number;
}): string {
  const dateAr = formatDeadlineAr(params.deadlineAt);
  const pending =
    params.pendingSlotCount > 1
      ? ` لسه فيه ${params.pendingSlotCount} خانات في البند ده محتاجة رفع أو تعديل.`
      : ' الخانة دي لسه محتاجة رفع أو تعديل.';
  if (params.kind === 'overdue') {
    const lateDays = Math.abs(params.daysRemaining);
    return `عدّى الموعد النهائي لبند «${params.itemTitleAr}» (${dateAr}) من ${lateDays} ${lateDays === 1 ? 'يوم' : 'أيام'}.${pending} افتح ملف الكلية وارفع المطلوب في أقرب وقت.`;
  }
  if (params.kind === '1d') {
    const when =
      params.daysRemaining === 0 ? 'النهارده' : 'بكره';
    return `الموعد النهائي لبند «${params.itemTitleAr}» ${when} (${dateAr}).${pending}`;
  }
  return `الموعد النهائي لبند «${params.itemTitleAr}» قرب: باقي ${params.daysRemaining} أيام (${dateAr}).${pending}`;
}

/**
 * Sweep one faculty (or all when facultyId is null). Returns how many
 * reminders were newly sent. Never throws: a reminder failure must not
 * break the read that triggered it.
 */
let reminderIndexReady: Promise<void> | null = null;

/**
 * The dedupe guarantee is the unique index; make sure it actually
 * exists before the first claim (auto-indexing is not something to
 * assume on a fresh serverless deploy).
 */
function ensureReminderIndex(): Promise<void> {
  if (!reminderIndexReady) {
    reminderIndexReady = ChecklistReminderLogModel.createIndexes()
      .then(() => undefined)
      .catch((err: unknown) => {
        // Best effort: the upsert claim below still dedupes sequential
        // reads; the index only hardens concurrent instances. Never
        // let index creation (e.g. a full disk) kill reminders.
        logger.warn('checklist reminder index creation failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }
  return reminderIndexReady;
}

export async function sweepChecklistDeadlineReminders(params: {
  facultyId: Types.ObjectId | null;
  now?: Date;
}): Promise<number> {
  try {
    await ensureReminderIndex();
    const now = params.now ?? new Date();
    const filter: Record<string, unknown> = {
      isActive: true,
      deadlineAt: { $ne: null },
    };
    if (params.facultyId) filter.facultyId = params.facultyId;
    const items = await ChecklistItemModel.find(filter).lean<
      ChecklistItemRaw[]
    >();
    if (items.length === 0) return 0;

    const due = items
      .map((item) => {
        const deadlineAt = item.deadlineAt as Date;
        const daysRemaining = checklistDeadlineDaysRemaining(deadlineAt, now);
        return {
          item,
          deadlineAt,
          daysRemaining,
          kind: reminderKindForDaysRemaining(daysRemaining),
        };
      })
      .filter(
        (row): row is typeof row & { kind: ChecklistReminderKind } =>
          row.kind !== null,
      );
    if (due.length === 0) return 0;

    // Pending slots per item: only missing / needs-modification count.
    const pendingSlots = await ChecklistSlotModel.find({
      isActive: true,
      countedInPercentage: true,
      status: {
        $in: [
          CHECKLIST_STATUSES.MISSING,
          CHECKLIST_STATUSES.NEEDS_MODIFICATION,
        ],
      },
      $or: due.map((row) => ({
        facultyId: row.item.facultyId,
        itemKey: row.item.itemKey,
      })),
    })
      .select('facultyId itemKey')
      .lean<Array<{ facultyId: Types.ObjectId; itemKey: string }>>();
    const pendingCountByItem = new Map<string, number>();
    for (const slot of pendingSlots) {
      const key = `${slot.facultyId.toHexString()}|${slot.itemKey}`;
      pendingCountByItem.set(key, (pendingCountByItem.get(key) ?? 0) + 1);
    }

    let sent = 0;
    for (const row of due) {
      const pendingSlotCount =
        pendingCountByItem.get(
          `${row.item.facultyId.toHexString()}|${row.item.itemKey}`,
        ) ?? 0;
      if (pendingSlotCount === 0) continue;

      const dedupeKey = [
        'checklist-deadline',
        row.item._id.toHexString(),
        row.deadlineAt.toISOString().slice(0, 10),
        row.kind,
      ].join(':');
      // Atomic claim: insert only when this dedupeKey is new. The
      // unique index makes concurrent instances safe; the upsert
      // alone already dedupes sequential reads.
      let claimed: unknown;
      try {
        claimed = await ChecklistReminderLogModel.findOneAndUpdate(
          { dedupeKey },
          {
            $setOnInsert: {
              dedupeKey,
              facultyId: row.item.facultyId,
              itemId: row.item._id,
              kind: row.kind,
              deadlineAt: row.deadlineAt,
            },
          },
          { upsert: true, returnDocument: 'before' },
        ).lean();
      } catch (err) {
        // Duplicate key = another instance claimed it first.
        if ((err as { code?: number }).code === 11000) continue;
        throw err;
      }
      if (claimed) continue; // already reminded for this kind/date

      try {
        await NotificationsService.notifyChecklistDeadlineReminder({
          itemId: row.item._id,
          facultyId: row.item.facultyId,
          itemTitleAr: row.item.titleAr,
          bodyAr: reminderBodyAr({
            kind: row.kind,
            itemTitleAr: row.item.titleAr,
            deadlineAt: row.deadlineAt,
            daysRemaining: row.daysRemaining,
            pendingSlotCount,
          }),
        });
        sent += 1;
      } catch (err) {
        // Release the claim so a later read can retry the reminder.
        await ChecklistReminderLogModel.deleteOne({ dedupeKey }).catch(
          () => undefined,
        );
        logger.error('checklist deadline reminder notify failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return sent;
  } catch (err) {
    logger.error('checklist deadline reminder sweep failed', {
      error: err instanceof Error ? err.message : String(err),
    });
    return 0;
  }
}
