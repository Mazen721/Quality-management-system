import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const savedEnv = { ...process.env };
let tempDir: string;

function setValidProductionEnv(overrides: Record<string, string> = {}): void {
  process.env.NODE_ENV = 'production';
  delete process.env.VERCEL;
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/qms_env_test';
  process.env.JWT_ACCESS_SECRET = 'a'.repeat(48);
  process.env.JWT_REFRESH_SECRET = 'b'.repeat(48);
  process.env.CLIENT_URL = 'https://qms.example.edu.eg';
  process.env.TRUST_PROXY = '';
  process.env.COOKIE_SECURE = '';
  process.env.COOKIE_SAME_SITE = '';
  process.env.STORAGE_DRIVER = 'local';
  process.env.STORAGE_LOCAL_DIR = tempDir;
  process.env.CLOUDINARY_CLOUD_NAME = '';
  process.env.CLOUDINARY_API_KEY = '';
  process.env.CLOUDINARY_API_SECRET = '';
  process.env.ENABLE_DEMO_LOGIN = 'false';
  process.env.ALLOW_DEMO_LOGIN_IN_PROD = '';
  for (const [key, value] of Object.entries(overrides)) {
    if (value === '__UNSET__') {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

async function loadFreshEnv() {
  vi.resetModules();
  const mod = await import('../config/env.js');
  return mod.loadEnv();
}

describe('fail-fast environment validation', () => {
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qms-env-test-'));
    setValidProductionEnv();
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('accepts a complete production configuration and derives on-prem cookie policy', async () => {
    const env = await loadFreshEnv();
    expect(env.NODE_ENV).toBe('production');
    expect(env.COOKIE_SAME_SITE).toBe('lax');
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.TRUST_PROXY).toBe(false);
  });

  it('allows plain-HTTP intranet deployments with non-secure lax cookies', async () => {
    setValidProductionEnv({ CLIENT_URL: 'http://192.168.10.25:5173' });
    const env = await loadFreshEnv();
    expect(env.COOKIE_SAME_SITE).toBe('lax');
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it('defaults Vercel to trust proxy 1, SameSite=None, and secure cookies', async () => {
    setValidProductionEnv({
      VERCEL: '1',
      STORAGE_DRIVER: 'cloudinary',
      CLOUDINARY_CLOUD_NAME: 'cloud',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
    });
    const env = await loadFreshEnv();
    expect(env.TRUST_PROXY).toBe(1);
    expect(env.COOKIE_SAME_SITE).toBe('none');
    expect(env.COOKIE_SECURE).toBe(true);
  });

  it('honors explicit TRUST_PROXY, COOKIE_SECURE, and COOKIE_SAME_SITE values', async () => {
    setValidProductionEnv({
      TRUST_PROXY: '2',
      COOKIE_SECURE: 'false',
      COOKIE_SAME_SITE: 'strict',
      CLIENT_URL: 'https://qms.example.edu.eg',
    });
    const env = await loadFreshEnv();
    expect(env.TRUST_PROXY).toBe(2);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.COOKIE_SAME_SITE).toBe('strict');
  });

  it.each([
    ['missing', '__UNSET__'],
    ['short', 'too-short-secret'],
    ['dev placeholder', 'dev-access-secret-replace-in-production-64chars'],
    ['replace-with placeholder', 'replace-with-64-char-random-hex-secret-for-access-tokens'],
  ])('rejects %s JWT_ACCESS_SECRET outside tests', async (_label, value) => {
    setValidProductionEnv({ JWT_ACCESS_SECRET: value });
    await expect(loadFreshEnv()).rejects.toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejects identical JWT secrets', async () => {
    const same = 'c'.repeat(48);
    setValidProductionEnv({
      JWT_ACCESS_SECRET: same,
      JWT_REFRESH_SECRET: same,
    });
    await expect(loadFreshEnv()).rejects.toThrow(/distinct/);
  });

  it('rejects missing MONGODB_URI in production', async () => {
    setValidProductionEnv({ MONGODB_URI: '' });
    await expect(loadFreshEnv()).rejects.toThrow(/MONGODB_URI/);
  });

  it('rejects an invalid CLIENT_URL in production', async () => {
    setValidProductionEnv({ CLIENT_URL: 'not-a-url' });
    await expect(loadFreshEnv()).rejects.toThrow(/CLIENT_URL/);
  });

  it('rejects cloudinary driver when any key is missing in production', async () => {
    setValidProductionEnv({
      STORAGE_DRIVER: 'cloudinary',
      CLOUDINARY_CLOUD_NAME: 'cloud',
      CLOUDINARY_API_KEY: '',
      CLOUDINARY_API_SECRET: 'secret',
    });
    await expect(loadFreshEnv()).rejects.toThrow(/CLOUDINARY_API_KEY/);
  });

  it('rejects unimplemented s3 storage in production', async () => {
    setValidProductionEnv({ STORAGE_DRIVER: 's3' });
    await expect(loadFreshEnv()).rejects.toThrow(/not implemented/i);
  });

  it('rejects a non-writable STORAGE_LOCAL_DIR in production', async () => {
    const filePath = path.join(tempDir, 'not-a-directory');
    fs.writeFileSync(filePath, 'x');
    setValidProductionEnv({ STORAGE_LOCAL_DIR: filePath });
    await expect(loadFreshEnv()).rejects.toThrow(/STORAGE_LOCAL_DIR/);
  });

  it('rejects ENABLE_DEMO_LOGIN=true in production without the explicit showcase flag', async () => {
    setValidProductionEnv({ ENABLE_DEMO_LOGIN: 'true' });
    await expect(loadFreshEnv()).rejects.toThrow(/ENABLE_DEMO_LOGIN/);

    setValidProductionEnv({
      ENABLE_DEMO_LOGIN: 'true',
      ALLOW_DEMO_LOGIN_IN_PROD: 'true',
    });
    const env = await loadFreshEnv();
    expect(env.ENABLE_DEMO_LOGIN).toBe(true);
    expect(env.ALLOW_DEMO_LOGIN_IN_PROD).toBe(true);
  });
});
