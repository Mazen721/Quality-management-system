import type { Readable } from 'node:stream';

export interface StoragePutResult {
  byteSize: number;
  sha256Checksum: string;
}

export interface StorageStatResult {
  byteSize: number;
}

export interface IStorageProvider {
  readonly providerName: 'LOCAL' | 'S3';
  putStream(storageKey: string, stream: Readable): Promise<StoragePutResult>;
  putBuffer(storageKey: string, data: Buffer): Promise<StoragePutResult>;
  openReadStream(storageKey: string): Readable;
  stat(storageKey: string): Promise<StorageStatResult>;
  exists(storageKey: string): Promise<boolean>;
  deleteObject(storageKey: string): Promise<void>;
}
