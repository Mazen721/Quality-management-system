import { createHash } from 'node:crypto';
import { PassThrough, Readable, Transform, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { API_ERROR_CODES } from '@qms/shared';
import { v2 as cloudinarySdk } from 'cloudinary';
import { loadEnv } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import type {
  DirectUploadAsset,
  IStorageProvider,
  SignedDirectUpload,
  StoragePutResult,
  StorageStatResult,
} from './storage.interface.js';

/**
 * Cloudinary storage driver (Vercel deployment path).
 *
 * Assets are uploaded with delivery type `authenticated`, so originals are
 * never reachable from a guessable public URL: reads go through a
 * short-lived signed download URL minted server-side after the API's own
 * RBAC checks. Documents (PDF/DOCX/XLSX) are stored as `raw` so bytes are
 * delivered exactly as uploaded; evacuation videos as `video`.
 *
 * Persisted storage keys are self-describing:
 *   cloudinary:authenticated:raw:<folder>/checklist/<slot>/v1-<uuid>.pdf
 *   cloudinary:authenticated:video:<folder>/checklist/<slot>/v1-<uuid>.mp4
 * (for video the public_id is the same path without the .mp4 suffix).
 *
 * Note: PDF delivery also depends on the Cloudinary account setting
 * "Allow delivery of PDF and ZIP files" (Settings → Security). See
 * specs/002-simplify-checklist/DEPLOY.md.
 */

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder: string;
}

interface CloudinaryUploadResult {
  public_id: string;
  resource_type: string;
  type: string;
  format?: string;
  bytes: number;
  [key: string]: unknown;
}

interface CloudinaryResourceResult {
  public_id: string;
  resource_type: string;
  type: string;
  format?: string;
  bytes: number;
  [key: string]: unknown;
}

/** Minimal SDK surface, injectable so unit tests never touch the network. */
export interface CloudinaryClientLike {
  config(options: Record<string, unknown>): unknown;
  uploader: {
    upload_stream(
      options: Record<string, unknown>,
      callback: (
        error: unknown,
        result?: CloudinaryUploadResult,
      ) => void,
    ): Writable;
    destroy(
      publicId: string,
      options: Record<string, unknown>,
    ): Promise<{ result?: string }>;
  };
  api: {
    resource(
      publicId: string,
      options: Record<string, unknown>,
    ): Promise<CloudinaryResourceResult>;
  };
  utils: {
    api_sign_request(
      params: Record<string, string | number | boolean>,
      apiSecret: string,
    ): string;
    private_download_url(
      publicId: string,
      format: string,
      options: Record<string, unknown>,
    ): string;
  };
}

type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: unknown;
}>;

interface ParsedStorageKey {
  resourceType: 'raw' | 'video';
  /** Folder-prefixed path including extension, e.g. mnu-quality/checklist/…/v1.pdf */
  pathWithExtension: string;
  publicId: string;
  format: string;
}

const KEY_PREFIX = 'cloudinary:authenticated:';

function storageError(messageAr: string, statusCode = 502): AppError {
  return new AppError({
    statusCode,
    code: API_ERROR_CODES.INTERNAL_ERROR,
    messageAr,
  });
}

function extensionOf(logicalKey: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(logicalKey.trim());
  return match ? match[1].toLowerCase() : '';
}

export class CloudinaryStorageProvider implements IStorageProvider {
  public readonly providerName = 'CLOUDINARY' as const;
  private readonly config: CloudinaryConfig;
  private readonly client: CloudinaryClientLike;
  private readonly fetchFn: FetchLike;

  constructor(
    config?: CloudinaryConfig,
    deps?: { client?: CloudinaryClientLike; fetchFn?: FetchLike },
  ) {
    if (config) {
      this.config = config;
    } else {
      const env = loadEnv();
      this.config = {
        cloudName: env.CLOUDINARY_CLOUD_NAME,
        apiKey: env.CLOUDINARY_API_KEY,
        apiSecret: env.CLOUDINARY_API_SECRET,
        folder: env.CLOUDINARY_FOLDER,
      };
    }
    if (
      !this.config.cloudName ||
      !this.config.apiKey ||
      !this.config.apiSecret
    ) {
      throw storageError(
        'إعدادات Cloudinary ناقصة على السيرفر؛ راجع متغيرات CLOUDINARY_CLOUD_NAME وCLOUDINARY_API_KEY وCLOUDINARY_API_SECRET.',
        503,
      );
    }
    this.config = {
      ...this.config,
      folder: this.config.folder.replace(/^\/+|\/+$/g, '') || 'mnu-quality',
    };
    this.client =
      deps?.client ??
      (cloudinarySdk as unknown as CloudinaryClientLike);
    this.fetchFn =
      deps?.fetchFn ??
      ((input, init) =>
        fetch(input, init) as unknown as ReturnType<FetchLike>);
    this.configureClient();
  }

  private configureClient(): void {
    this.client.config({
      cloud_name: this.config.cloudName,
      api_key: this.config.apiKey,
      api_secret: this.config.apiSecret,
      secure: true,
    });
  }

  /** Logical key (checklist/…) → canonical persisted key. */
  private canonicalKey(logicalKey: string): string {
    if (logicalKey.startsWith(KEY_PREFIX)) return logicalKey;
    const clean = logicalKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean || clean.includes('..')) {
      throw storageError('مسار تخزين الملف غير صالح.', 400);
    }
    const resourceType = extensionOf(clean) === 'mp4' ? 'video' : 'raw';
    return `${KEY_PREFIX}${resourceType}:${this.config.folder}/${clean}`;
  }

  private parseKey(storageKey: string): ParsedStorageKey {
    const canonical = this.canonicalKey(storageKey);
    const rest = canonical.slice(KEY_PREFIX.length);
    const separator = rest.indexOf(':');
    const resourceType = rest.slice(0, separator);
    const pathWithExtension = rest.slice(separator + 1);
    if (
      (resourceType !== 'raw' && resourceType !== 'video') ||
      !pathWithExtension ||
      pathWithExtension.includes('..')
    ) {
      throw storageError('مسار تخزين الملف غير صالح.', 400);
    }
    const format = extensionOf(pathWithExtension);
    const publicId =
      resourceType === 'video' && format
        ? pathWithExtension.slice(0, -(format.length + 1))
        : pathWithExtension;
    return { resourceType, pathWithExtension, publicId, format };
  }

  private startUpload(parsed: ParsedStorageKey): {
    uploadStream: Writable;
    resultPromise: Promise<CloudinaryUploadResult>;
  } {
    this.configureClient();
    let uploadStream!: Writable;
    const resultPromise = new Promise<CloudinaryUploadResult>(
      (resolve, reject) => {
        uploadStream = this.client.uploader.upload_stream(
          {
            public_id: parsed.publicId,
            resource_type: parsed.resourceType,
            type: 'authenticated',
            overwrite: false,
            unique_filename: false,
            use_filename: false,
            invalidate: false,
          },
          (error, uploadResult) => {
            if (error || !uploadResult) {
              reject(
                storageError(
                  'تعذر رفع الملف إلى Cloudinary؛ تأكد من إعدادات الحساب وحاول مرة أخرى.',
                ),
              );
              return;
            }
            resolve(uploadResult);
          },
        );
        uploadStream.on('error', () =>
          reject(
            storageError(
              'تعذر رفع الملف إلى Cloudinary؛ تأكد من إعدادات الحساب وحاول مرة أخرى.',
            ),
          ),
        );
      },
    );
    return { uploadStream, resultPromise };
  }

  async putBuffer(
    storageKey: string,
    data: Buffer,
  ): Promise<StoragePutResult> {
    return this.putStream(storageKey, Readable.from([data]));
  }

  async putStream(
    storageKey: string,
    stream: Readable,
  ): Promise<StoragePutResult> {
    const canonical = this.canonicalKey(storageKey);
    const parsed = this.parseKey(canonical);
    const { uploadStream, resultPromise } = this.startUpload(parsed);
    const hash = createHash('sha256');
    let byteSize = 0;

    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        byteSize += buffer.byteLength;
        hash.update(buffer);
        callback(null, buffer);
      },
    });

    try {
      await pipeline(stream, meter, uploadStream);
    } catch (err) {
      await resultPromise.catch(() => undefined);
      throw err instanceof AppError
        ? err
        : storageError(
            'تعذر رفع الملف إلى Cloudinary؛ تأكد من إعدادات الحساب وحاول مرة أخرى.',
          );
    }

    const result = await resultPromise;
    if (
      result.public_id !== parsed.publicId ||
      result.resource_type !== parsed.resourceType ||
      result.type !== 'authenticated' ||
      result.bytes !== byteSize
    ) {
      throw storageError(
        'Cloudinary رجّع بيانات ملف مختلفة عن المتوقع، فلم يتم تسجيل الرفع.',
      );
    }

    return {
      byteSize,
      sha256Checksum: hash.digest('hex'),
      storageKey: canonical,
    };
  }

  async createSignedDirectUpload(
    logicalStorageKey: string,
  ): Promise<SignedDirectUpload> {
    const canonical = this.canonicalKey(logicalStorageKey);
    const parsed = this.parseKey(canonical);
    const timestamp = Math.floor(Date.now() / 1000);
    // Every field the browser sends (except file/api_key/signature) is
    // signed, so the browser cannot change destination, delivery type, or
    // overwrite behaviour. Signatures are valid for one hour.
    const paramsToSign: Record<string, string | number | boolean> = {
      invalidate: false,
      overwrite: false,
      public_id: parsed.publicId,
      timestamp,
      type: 'authenticated',
      unique_filename: false,
      use_filename: false,
    };
    this.configureClient();
    const signature = this.client.utils.api_sign_request(
      paramsToSign,
      this.config.apiSecret,
    );

    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.config.cloudName}/${parsed.resourceType}/upload`,
      storageKey: canonical,
      fields: {
        api_key: this.config.apiKey,
        invalidate: 'false',
        overwrite: 'false',
        public_id: parsed.publicId,
        signature,
        timestamp: String(timestamp),
        type: 'authenticated',
        unique_filename: 'false',
        use_filename: 'false',
      },
      expiresAt: new Date((timestamp + 3600) * 1000),
    };
  }

  async verifyDirectUpload(
    storageKey: string,
  ): Promise<DirectUploadAsset> {
    const parsed = this.parseKey(storageKey);
    this.configureClient();
    let resource: CloudinaryResourceResult;
    try {
      resource = await this.client.api.resource(parsed.publicId, {
        resource_type: parsed.resourceType,
        type: 'authenticated',
      });
    } catch {
      throw storageError(
        'الملف المرفوع مباشرة غير موجود على Cloudinary؛ أعد الرفع مرة أخرى.',
        400,
      );
    }
    const format = (resource.format ?? parsed.format).toLowerCase();
    if (
      resource.public_id !== parsed.publicId ||
      resource.resource_type !== parsed.resourceType ||
      resource.type !== 'authenticated' ||
      !Number.isFinite(resource.bytes) ||
      resource.bytes <= 0
    ) {
      throw storageError(
        'بيانات الملف على Cloudinary لا تطابق طلب الرفع، فلم يتم تسجيله.',
        400,
      );
    }
    return {
      storageKey: this.canonicalKey(storageKey),
      byteSize: resource.bytes,
      format,
      resourceType: parsed.resourceType,
    };
  }

  async createSignedDownloadUrl(
    storageKey: string,
    expiresInSeconds = 3600,
  ): Promise<{ url: string; expiresAt: Date }> {
    const parsed = this.parseKey(storageKey);
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);
    this.configureClient();
    const url = this.client.utils.private_download_url(
      parsed.publicId,
      parsed.format,
      {
        resource_type: parsed.resourceType,
        type: 'authenticated',
        expires_at: Math.floor(expiresAt.getTime() / 1000),
        attachment: false,
      },
    );
    return { url, expiresAt };
  }

  openReadStream(storageKey: string): Readable {
    const output = new PassThrough();
    void (async () => {
      try {
        const { url } = await this.createSignedDownloadUrl(storageKey);
        const response = await this.fetchFn(url);
        if (!response.ok || !response.body) {
          throw storageError(
            'تعذر قراءة الملف من Cloudinary؛ لو الملف PDF تأكد من تفعيل Allow delivery of PDF and ZIP في إعدادات Cloudinary.',
          );
        }
        const source = Readable.from(
          response.body as AsyncIterable<Uint8Array>,
        );
        // pipeline honors destination backpressure instead of buffering the
        // entire remote file in memory with a fire-and-forget write loop.
        await pipeline(source, output);
      } catch (err) {
        if (!output.destroyed) {
          output.destroy(
            err instanceof Error
              ? err
              : storageError('تعذر قراءة الملف من Cloudinary.'),
          );
        }
      }
    })();
    return output;
  }

  async stat(storageKey: string): Promise<StorageStatResult> {
    const asset = await this.verifyDirectUpload(storageKey);
    return { byteSize: asset.byteSize };
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      await this.verifyDirectUpload(storageKey);
      return true;
    } catch {
      return false;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const parsed = this.parseKey(storageKey);
    this.configureClient();
    await this.client.uploader.destroy(parsed.publicId, {
      resource_type: parsed.resourceType,
      type: 'authenticated',
      invalidate: true,
    });
  }
}
