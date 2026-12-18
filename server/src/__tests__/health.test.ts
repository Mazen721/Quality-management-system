import http from 'node:http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ERROR_CODES } from '@qms/shared';
import { createApp } from '../app.js';

describe('server health, readiness, and Arabic error envelopes', () => {
  let server: http.Server;
  let baseUrl: string;
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to resolve ephemeral test server port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await mongoose.disconnect().catch(() => undefined);
    await mongod.stop();
  });

  it('GET /api/health returns instant static 200 without DB state', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      success: boolean;
      data: Record<string, unknown>;
    };
    expect(payload.success).toBe(true);
    expect(payload.data).toEqual({ status: 'ok' });
    expect(payload.data.db).toBeUndefined();
  });

  it('GET /api/ready returns 503 when MongoDB is not connected', async () => {
    await mongoose.disconnect().catch(() => undefined);
    const response = await fetch(`${baseUrl}/api/ready`);
    expect(response.status).toBe(503);

    const payload = (await response.json()) as {
      success: boolean;
      error: { code: string; messageAr: string };
    };
    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe(API_ERROR_CODES.INTERNAL_ERROR);
    expect(payload.error.messageAr).not.toMatch(
      /mongodb|ECONNREFUSED|127\.0\.0\.1/i,
    );
  });

  it('GET /api/ready returns 200 when MongoDB ping succeeds', async () => {
    await mongoose.connect(mongod.getUri());
    const response = await fetch(`${baseUrl}/api/ready`);
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      success: boolean;
      data: { status: string };
    };
    expect(payload.success).toBe(true);
    expect(payload.data.status).toBe('ready');
    await mongoose.disconnect();
  });

  it('unknown routes return 404 with Arabic RESOURCE_NOT_FOUND envelope', async () => {
    const response = await fetch(`${baseUrl}/api/non-existent-endpoint`);
    expect(response.status).toBe(404);

    const payload = (await response.json()) as {
      success: boolean;
      error: { code: string; messageAr: string };
    };
    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe(API_ERROR_CODES.RESOURCE_NOT_FOUND);
    expect(payload.error.messageAr).toMatch(/[\u0600-\u06FF]/);
  });
});
