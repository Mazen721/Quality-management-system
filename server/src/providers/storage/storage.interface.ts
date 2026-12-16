import type { Readable } from 'node:stream';

export interface StoragePutResult {
  byteSize: number;
  sha256Checksum: string;
  /**
   * Canonical key to persist. Remote drivers may namespace/encode the
   * logical key they were given; callers must store this when present.
   */
  storageKey?: string;
}

export interface StorageStatResult {
  byteSize: number;
}

export interface SignedDirectUpload {
  uploadUrl: string;
  storageKey: string;
  fields: Record<string, string>;
  expiresAt: Date;
}

export interface DirectUploadAsset {
  storageKey: string;
  byteSize: number;
  /** Lowercase extension reported by the storage service, e.g. pdf/mp4. */
  format: string;
  resourceType: 'raw' | 'video';
}

export interface IStorageProvider {
  readonly providerName: 'LOCAL' | 'S3' | 'CLOUDINARY';
  putStream(storageKey: string, stream: Readable): Promise<StoragePutResult>;
  putBuffer(storageKey: string, data: Buffer): Promise<StoragePutResult>;
  openReadStream(storageKey: string): Readable;
  stat(storageKey: string): Promise<StorageStatResult>;
  exists(storageKey: string): Promise<boolean>;
  deleteObject(storageKey: string): Promise<void>;
  /**
   * Optional browser-direct upload support. Present on Cloudinary so large
   * files bypass the Vercel function's ~4.5 MB request-body limit; absent on
   * the local driver, where callers fall back to multipart through the API.
   */
  createSignedDirectUpload?(
    logicalStorageKey: string,
  ): Promise<SignedDirectUpload>;
  verifyDirectUpload?(storageKey: string): Promise<DirectUploadAsset>;
  /** Short-lived signed download URL for remote storage, else null. */
  createSignedDownloadUrl?(
    storageKey: string,
    expiresInSeconds?: number,
  ): Promise<{ url: string; expiresAt: Date } | null>;
}
