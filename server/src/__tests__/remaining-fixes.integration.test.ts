import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { POLYMORPHIC_ENTITY_TYPES, USER_ROLES } from '@qms/shared';
import { refreshSessionKey } from '../middlewares/rateLimiter.js';
import { AuditLogModel } from '../modules/audit/audit-log.model.js';
import { AuditService } from '../modules/audit/audit.service.js';
import {
  CHECKLIST_TEMPLATE_HASH,
  ensureChecklistBootstrap,
} from '../modules/checklist/checklist.service.js';
import { ChecklistSyncStateModel } from '../modules/checklist/checklist-sync-state.model.js';
import { ChecklistSlotModel } from '../modules/checklist/checklist-slot.model.js';
import {
  auditOutboxJob,
  enqueueOutboxJobs,
  waitForOutboxIdle,
} from '../modules/outbox/outbox.service.js';
import { seedInstitutionalData } from '../seeds/seed.js';

function fakeRefreshCookie(sub: string, sid: string): string {
  const payload = Buffer.from(JSON.stringify({ sub, sid })).toString(
    'base64url',
  );
  return `qms_refresh_token=header.${payload}.signature`;
}

describe('remaining review fixes (server)', () => {
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  }, 60_000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
  });

  it('outbox: audit job executes in background with before/after intact', async () => {
    const entityId = new Types.ObjectId();
    await enqueueOutboxJobs([
      auditOutboxJob({
        actor: {
          id: new Types.ObjectId(),
          email: 'centre@example.com',
          fullNameAr: 'مدير المركز',
          role: USER_ROLES.CENTER_ADMIN,
          jobTitleAr: 'مدير مركز ضمان الجودة',
        },
        action: 'CHECKLIST_SLOT_APPROVED',
        summaryAr: 'اعتمد المركز بندًا.',
        entityType: POLYMORPHIC_ENTITY_TYPES.CHECKLIST_SLOT,
        entityId,
        facultyId: null,
        beforeState: { status: 'WAITING_REVIEW' },
        afterState: { status: 'APPROVED' },
        requestMeta: { ipAddress: '10.0.0.1', userAgent: 'test' },
      }),
    ]);
    await waitForOutboxIdle();
    const entry = await AuditLogModel.findOne({
      action: 'CHECKLIST_SLOT_APPROVED',
    }).orFail();
    expect(entry.beforeState).toMatchObject({ status: 'WAITING_REVIEW' });
    expect(entry.afterState).toMatchObject({ status: 'APPROVED' });

    // Detail fetch returns the snapshots the list projection omits.
    const detail = await AuditService.getAuditLog(entry._id.toHexString());
    expect(detail.beforeState).toMatchObject({ status: 'WAITING_REVIEW' });
    expect(detail.afterState).toMatchObject({ status: 'APPROVED' });
    await expect(
      AuditService.getAuditLog(new Types.ObjectId().toHexString()),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refresh limiter buckets by session, not shared campus IP', () => {
    const reqFor = (cookie: string) =>
      ({
        headers: { cookie },
        ip: '196.0.0.1',
        socket: { remoteAddress: '196.0.0.1' },
      }) as never;
    const a = refreshSessionKey(reqFor(fakeRefreshCookie('user1', 's1')));
    const b = refreshSessionKey(reqFor(fakeRefreshCookie('user2', 's2')));
    const aAgain = refreshSessionKey(reqFor(fakeRefreshCookie('user1', 's1')));
    expect(a).not.toBe(b);
    expect(a).toBe(aAgain);
    expect(a.startsWith('refresh:session:')).toBe(true);
    // No cookie: falls back to an IP bucket.
    expect(refreshSessionKey(reqFor(''))).toContain('refresh:ip:');
  });

  it('template hash: stale hash re-syncs slots, current hash is a no-op read', async () => {
    await seedInstitutionalData();
    expect(CHECKLIST_TEMPLATE_HASH).toHaveLength(32);
    await ChecklistSyncStateModel.create({
      _id: 'slots',
      version: 1,
      templateHash: 'stale-hash-from-old-template',
    });
    await ensureChecklistBootstrap();
    expect(await ChecklistSlotModel.countDocuments()).toBeGreaterThan(0);
    const state = await ChecklistSyncStateModel.findById('slots').orFail();
    expect(state.templateHash).toBe(CHECKLIST_TEMPLATE_HASH);
    const count = await ChecklistSlotModel.countDocuments();
    await ensureChecklistBootstrap();
    expect(await ChecklistSlotModel.countDocuments()).toBe(count);
  });
});
