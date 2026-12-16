import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { Readable } from 'node:stream';
import type { ChecklistFacultyPageDto } from '@qms/shared';
import { createApp } from '../app.js';
import { FacultyModel } from '../modules/hierarchy/faculty.model.js';
import type {
  DirectUploadAsset,
  IStorageProvider,
  SignedDirectUpload,
  StoragePutResult,
  StorageStatResult,
} from '../providers/storage/storage.interface.js';
import {
  resetStorageProviderForTests,
  setStorageProviderForTests,
} from '../providers/storage/storage.provider.js';
import { seedInstitutionalData } from '../seeds/seed.js';

/** In-memory stand-in for Cloudinary direct uploads (no network). */
class FakeDirectStorage implements IStorageProvider {
  public readonly providerName = 'CLOUDINARY' as const;
  public readonly assets = new Map<string, Buffer>();

  async putBuffer(
    storageKey: string,
    data: Buffer,
  ): Promise<StoragePutResult> {
    const canonical = `cloudinary:authenticated:raw:mnu-quality/${storageKey}`;
    this.assets.set(canonical, data);
    return {
      byteSize: data.byteLength,
      sha256Checksum: createHash('sha256').update(data).digest('hex'),
      storageKey: canonical,
    };
  }

  async putStream(storageKey: string, stream: Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return this.putBuffer(storageKey, Buffer.concat(chunks));
  }

  openReadStream(storageKey: string): Readable {
    const data = this.assets.get(storageKey);
    if (!data) throw new Error('missing asset');
    return Readable.from(data);
  }

  async stat(storageKey: string): Promise<StorageStatResult> {
    return { byteSize: this.assets.get(storageKey)?.byteLength ?? 0 };
  }

  async exists(storageKey: string): Promise<boolean> {
    return this.assets.has(storageKey);
  }

  async deleteObject(storageKey: string): Promise<void> {
    this.assets.delete(storageKey);
  }

  async createSignedDirectUpload(
    logicalStorageKey: string,
  ): Promise<SignedDirectUpload> {
    const resourceType = logicalStorageKey.endsWith('.mp4')
      ? 'video'
      : 'raw';
    const storageKey = `cloudinary:authenticated:${resourceType}:mnu-quality/${logicalStorageKey}`;
    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/fake/${resourceType}/upload`,
      storageKey,
      fields: { public_id: logicalStorageKey, signature: 'signed' },
      expiresAt: new Date(Date.now() + 3600_000),
    };
  }

  async verifyDirectUpload(storageKey: string): Promise<DirectUploadAsset> {
    const data = this.assets.get(storageKey);
    if (!data) throw new Error('missing asset');
    const format = storageKey.split('.').pop() ?? '';
    return {
      storageKey,
      byteSize: data.byteLength,
      format,
      resourceType: format === 'mp4' ? 'video' : 'raw',
    };
  }

  async createSignedDownloadUrl(storageKey: string) {
    return {
      url: `https://res.cloudinary.com/fake/signed/${encodeURIComponent(storageKey)}`,
      expiresAt: new Date(Date.now() + 3600_000),
    };
  }
}

function pdfBuffer(tag = 'direct'): Buffer {
  return Buffer.from(
    `%PDF-1.4\n%QMS-${tag}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`,
    'utf8',
  );
}

describe('002 checklist direct-to-Cloudinary upload', () => {
  let mongod: MongoMemoryServer;
  let app: Express;
  let storage: FakeDirectStorage;

  async function demoSignIn(email: string): Promise<string> {
    const res = await request(app)
      .post('/api/auth/demo-login')
      .send({ email });
    expect(res.status).toBe(200);
    return res.body.data.accessToken as string;
  }

  async function engSlotId(token: string, itemKey: string): Promise<string> {
    const faculty = await FacultyModel.findOne({ code: 'ENG' }).orFail();
    const res = await request(app)
      .get(`/api/checklist/faculties/${faculty._id.toHexString()}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    const page = res.body.data as ChecklistFacultyPageDto;
    return page.slots.find((s) => s.itemKey === itemKey)!.id;
  }

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60_000);

  afterAll(async () => {
    resetStorageProviderForTests();
    await mongoose.disconnect();
    await mongod.stop();
  });

  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    for (const collection of collections) {
      await collection.deleteMany({});
    }
    process.env.ENABLE_DEMO_LOGIN = 'true';
    storage = new FakeDirectStorage();
    setStorageProviderForTests(storage);
    await seedInstitutionalData();
  });

  it('intent → browser upload → complete registers a waiting version; replay is refused', async () => {
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const slotId = await engSlotId(engToken, 'self-study');
    const file = pdfBuffer();

    const intent = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-intent`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ originalFilename: 'الدراسة-الذاتية.pdf', byteSize: file.byteLength });
    expect(intent.status).toBe(201);
    expect(intent.body.data.uploadUrl).toContain('/raw/upload');
    const storageKey = intent.body.data.storageKey as string;
    expect(storageKey).toContain(`/checklist/${slotId}/direct-`);

    // Simulate the browser → Cloudinary leg.
    storage.assets.set(storageKey, file);

    const complete = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-complete`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({
        storageKey,
        originalFilename: 'الدراسة-الذاتية.pdf',
        byteSize: file.byteLength,
      });
    expect(complete.status).toBe(201);
    expect(complete.body.data.status).toBe('WAITING_REVIEW');
    expect(complete.body.data.currentVersion.versionNumber).toBe(1);

    const replay = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-complete`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({
        storageKey,
        originalFilename: 'الدراسة-الذاتية.pdf',
        byteSize: file.byteLength,
      });
    expect(replay.status).toBe(409);

    const fileUrl = await request(app)
      .get(`/api/checklist/slots/${slotId}/file-url`)
      .set('Authorization', `Bearer ${engToken}`);
    expect(fileUrl.status).toBe(200);
    expect(fileUrl.body.data.url).toContain('res.cloudinary.com');
  });

  it('rejects wrong-format declared files and centre uploads at intent time', async () => {
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const centerToken = await demoSignIn('center.director@mnu.edu.eg');
    const slotId = await engSlotId(engToken, 'self-study');

    const wrongFormat = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-intent`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ originalFilename: 'malware.exe', byteSize: 1234 });
    expect(wrongFormat.status).toBe(400);
    expect(wrongFormat.body.error.messageAr).toContain('PDF');

    const centreIntent = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-intent`)
      .set('Authorization', `Bearer ${centerToken}`)
      .send({ originalFilename: 'doc.pdf', byteSize: 1234 });
    expect(centreIntent.status).toBe(403);
  });

  it('deletes and refuses an asset whose real bytes are not the declared format', async () => {
    const engToken = await demoSignIn('eng.quality@mnu.edu.eg');
    const slotId = await engSlotId(engToken, 'student-guide');
    const fake = Buffer.from('not a pdf at all, just text bytes here');

    const intent = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-intent`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ originalFilename: 'دليل-الطالب.pdf', byteSize: fake.byteLength });
    expect(intent.status).toBe(201);
    const storageKey = intent.body.data.storageKey as string;
    storage.assets.set(storageKey, fake);

    const complete = await request(app)
      .post(`/api/checklist/slots/${slotId}/direct-upload-complete`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({
        storageKey,
        originalFilename: 'دليل-الطالب.pdf',
        byteSize: fake.byteLength,
      });
    expect(complete.status).toBe(400);
    expect(storage.assets.has(storageKey)).toBe(false);
  });
});
