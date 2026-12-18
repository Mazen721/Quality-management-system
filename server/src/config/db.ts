import mongoose from 'mongoose';

mongoose.set('strict', 'throw');

export type DatabaseHealthState =
  | 'connected'
  | 'connecting'
  | 'disconnecting'
  | 'disconnected';

const READY_STATE_MAP: Record<number, DatabaseHealthState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDatabaseHealthState(): DatabaseHealthState {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

/**
 * Cached connection promise for serverless (Vercel) warm invocations: one
 * small pool per function instance instead of a new pool per request.
 * Atlas free tiers cap total connections, and many instances may exist.
 */
interface MongooseCache {
  promise: Promise<typeof mongoose> | null;
  uri: string | null;
}

const globalForMongoose = globalThis as typeof globalThis & {
  __qmsMongoose?: MongooseCache;
};

const cache: MongooseCache = globalForMongoose.__qmsMongoose ?? {
  promise: null,
  uri: null,
};
globalForMongoose.__qmsMongoose = cache;

export async function connectDatabase(mongoUri: string): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    return;
  }
  if (!cache.promise || cache.uri !== mongoUri) {
    cache.uri = mongoUri;
    cache.promise = mongoose
      .connect(mongoUri, {
        maxPoolSize: process.env.VERCEL ? 5 : 10,
        serverSelectionTimeoutMS: process.env.VERCEL ? 10_000 : 5_000,
      })
      .catch((error: unknown) => {
        // Never cache a rejected promise: the next invocation must retry.
        cache.promise = null;
        cache.uri = null;
        throw error;
      });
  }
  await cache.promise;
}

export async function pingDatabase(timeoutMs = 2000): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Database ping timed out'));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function disconnectDatabase(): Promise<void> {
  cache.promise = null;
  cache.uri = null;
  if (mongoose.connection.readyState === 0) {
    return;
  }
  await mongoose.disconnect();
}
