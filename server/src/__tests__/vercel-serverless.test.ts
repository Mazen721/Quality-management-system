import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Vercel serverless shape: no listen(), lazy cached Mongoose connection on
 * first non-liveness request. /api/health is a static liveness probe placed
 * before the lazy DB middleware; /api/ready pings MongoDB after connecting.
 * Env must be set before importing the app (loadEnv caches), hence the
 * dynamic imports.
 */
describe('Vercel serverless entry', () => {
  let mongod: MongoMemoryServer;
  const savedEnv = { ...process.env };

  function setProductionBaseEnv(): void {
    process.env.VERCEL = '1';
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_URI = mongod.getUri('qms_vercel_test');
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-16-chars';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-16-chars';
    process.env.CLIENT_URL = 'https://qms-frontend.example.vercel.app';
    process.env.ENABLE_DEMO_LOGIN = 'false';
    delete process.env.ALLOW_DEMO_LOGIN_IN_PROD;
  }

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
  }, 60_000);

  afterAll(async () => {
    process.env = savedEnv;
    await mongoose.disconnect().catch(() => undefined);
    await mongod.stop();
  });

  it('boots on Vercel with no Cloudinary env vars (ephemeral local fallback)', async () => {
    vi.resetModules();
    setProductionBaseEnv();
    process.env.STORAGE_DRIVER = 'local';
    process.env.STORAGE_LOCAL_DIR = './storage';
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const { loadEnv } = await import('../config/env.js');
    expect(() => loadEnv()).not.toThrow();
    const { getStorageProvider } = await import(
      '../providers/storage/storage.provider.js'
    );
    expect(getStorageProvider().providerName).toBe('LOCAL');

    await mongoose.disconnect().catch(() => undefined);
    const { default: app } = await import('../../api/index.js');

    // Liveness is static and does not connect to MongoDB.
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data).toEqual({ status: 'ok' });
    expect(mongoose.connection.readyState).toBe(0);

    // Readiness connects lazily and pings.
    const ready = await request(app).get('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.status).toBe('ready');
  });

  it('fails fast in production when cloudinary is selected without keys', async () => {
    vi.resetModules();
    setProductionBaseEnv();
    process.env.STORAGE_DRIVER = 'cloudinary';
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const { loadEnv } = await import('../config/env.js');
    expect(() => loadEnv()).toThrow(/CLOUDINARY/);
  });

  it('falls back to local storage without crashing when cloudinary keys are missing outside production', async () => {
    vi.resetModules();
    process.env.VERCEL = '1';
    process.env.NODE_ENV = 'development';
    process.env.STORAGE_DRIVER = 'cloudinary';
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const { getStorageProvider } = await import(
      '../providers/storage/storage.provider.js'
    );
    expect(getStorageProvider().providerName).toBe('LOCAL');
  });

  it('connects lazily on first request and serves readiness without listen()', async () => {
    vi.resetModules();
    setProductionBaseEnv();
    process.env.MONGODB_URI = mongod.getUri('qms_vercel_lazy_test');
    process.env.STORAGE_DRIVER = 'cloudinary';
    process.env.CLOUDINARY_CLOUD_NAME = 'fake-cloud';
    process.env.CLOUDINARY_API_KEY = 'fake-key';
    process.env.CLOUDINARY_API_SECRET = 'fake-secret';

    await mongoose.disconnect().catch(() => undefined);
    const { default: app } = await import('../../api/index.js');
    expect(mongoose.connection.readyState).toBe(0);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data).toEqual({ status: 'ok' });
    expect(mongoose.connection.readyState).toBe(0);

    const ready = await request(app).get('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.status).toBe('ready');
    expect(mongoose.connection.readyState).toBe(1);

    // Second request reuses the cached connection.
    const again = await request(app).get('/api/ready');
    expect(again.status).toBe(200);
  });
});
