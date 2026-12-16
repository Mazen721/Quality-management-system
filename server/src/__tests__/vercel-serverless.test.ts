import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Vercel serverless shape: no listen(), lazy cached Mongoose connection on
 * first request, Cloudinary storage enforced by env validation.
 * Env must be set before importing the app (loadEnv caches), hence the
 * dynamic imports.
 */
describe('Vercel serverless entry', () => {
  let mongod: MongoMemoryServer;
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
  }, 60_000);

  afterAll(async () => {
    process.env = savedEnv;
    await mongoose.disconnect().catch(() => undefined);
    await mongod.stop();
  });

  it('rejects local storage on Vercel at env validation', async () => {
    vi.resetModules();
    process.env.VERCEL = '1';
    process.env.STORAGE_DRIVER = 'local';
    const { loadEnv } = await import('../config/env.js');
    expect(() => loadEnv()).toThrow(/STORAGE_DRIVER/);
  });

  it('connects lazily on first request and serves health without listen()', async () => {
    vi.resetModules();
    process.env.VERCEL = '1';
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_URI = mongod.getUri('qms_vercel_test');
    process.env.STORAGE_DRIVER = 'cloudinary';
    process.env.CLOUDINARY_CLOUD_NAME = 'fake-cloud';
    process.env.CLOUDINARY_API_KEY = 'fake-key';
    process.env.CLOUDINARY_API_SECRET = 'fake-secret';
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-16-chars';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-16-chars';
    process.env.CLIENT_URL = 'https://qms-frontend.example.vercel.app';

    const { default: app } = await import('../../api/index.js');
    expect(mongoose.connection.readyState).toBe(0);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.data.db).toBe('connected');
    expect(mongoose.connection.readyState).toBe(1);

    // Second request reuses the cached connection.
    const again = await request(app).get('/api/health');
    expect(again.status).toBe(200);
  });
});
