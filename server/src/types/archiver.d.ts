/**
 * Minimal typings for the parts of `archiver` this codebase uses
 * (the package ships no types of its own).
 */
declare module 'archiver' {
  import type { Readable, Transform } from 'node:stream';

  export interface ArchiverEntryOptions {
    name: string;
    /** Store without compression (already-compressed media). */
    store?: boolean;
    date?: Date;
  }

  export interface Archiver extends Transform {
    append(
      source: Readable | Buffer | string,
      options: ArchiverEntryOptions,
    ): this;
    finalize(): Promise<void>;
    pointer(): number;
  }

  export default function archiver(
    format: 'zip',
    options?: { zlib?: { level?: number } },
  ): Archiver;
}
