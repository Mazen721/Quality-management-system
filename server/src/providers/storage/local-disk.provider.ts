import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { API_ERROR_CODES } from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import type {
  IStorageProvider,
  StoragePutResult,
  StorageStatResult,
} from './storage.interface.js';

export class LocalDiskStorageProvider implements IStorageProvider {
  public readonly providerName = 'LOCAL' as const;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    const configured = rootDir ?? loadEnv().STORAGE_LOCAL_DIR;
    if (process.env.VERCEL && !rootDir) {
      // Interim deploy before Cloudinary keys exist (Mazen, 2026-12-16):
      // the only writable place is /tmp and it is ephemeral — uploads work
      // but may vanish on redeploy/cold start. Never crash for it.
      this.rootDir = '/tmp/qms-storage';
      console.warn(
        '[storage] Vercel without Cloudinary: using ephemeral /tmp storage; uploads may be lost on redeploy until CLOUDINARY_* env vars are set.',
      );
      return;
    }
    this.rootDir = path.resolve(process.cwd(), configured);
  }

  private resolveSafePath(storageKey: string): string {
    const normalizedKey = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedKey || normalizedKey.includes('..')) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'مسار تخزين الملف غير صالح.',
      });
    }
    const targetPath = path.resolve(this.rootDir, normalizedKey);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;

    if (!targetPath.startsWith(rootWithSep)) {
      throw new AppError({
        statusCode: 400,
        code: API_ERROR_CODES.VALIDATION_ERROR,
        messageAr: 'مسار تخزين الملف خارج النطاق المصرح به.',
      });
    }
    return targetPath;
  }

  async putStream(
    storageKey: string,
    stream: Readable,
  ): Promise<StoragePutResult> {
    const targetPath = this.resolveSafePath(storageKey);
    const parentDir = path.dirname(targetPath);
    await fs.mkdir(parentDir, { recursive: true });

    const tempPath = `${targetPath}.${Date.now()}.tmp`;
    const hash = createHash('sha256');
    let byteSize = 0;

    stream.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      byteSize += buf.byteLength;
      hash.update(buf);
    });

    try {
      await pipeline(stream, createWriteStream(tempPath, { flags: 'wx' }));
      await fs.rename(tempPath, targetPath);
      return {
        byteSize,
        sha256Checksum: hash.digest('hex'),
      };
    } catch (err) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  async putBuffer(storageKey: string, data: Buffer): Promise<StoragePutResult> {
    return this.putStream(storageKey, Readable.from(data));
  }

  openReadStream(storageKey: string): Readable {
    const targetPath = this.resolveSafePath(storageKey);
    return createReadStream(targetPath);
  }

  async stat(storageKey: string): Promise<StorageStatResult> {
    const targetPath = this.resolveSafePath(storageKey);
    const info = await fs.stat(targetPath);
    return { byteSize: info.size };
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fs.rm(targetPath, { force: true });
  }
}

