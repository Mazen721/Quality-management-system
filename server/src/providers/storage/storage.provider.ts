import { API_ERROR_CODES } from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import { CloudinaryStorageProvider } from './cloudinary.provider.js';
import { LocalDiskStorageProvider } from './local-disk.provider.js';
import type { IStorageProvider } from './storage.interface.js';

let cachedStorageProvider: IStorageProvider | null = null;
let cachedDriver: string | null = null;
const providersByName = new Map<string, IStorageProvider>();

/**
 * Storage driver selection by env:
 * - local (default): dev/tests, files under STORAGE_LOCAL_DIR.
 * - cloudinary: Vercel deployment; required when VERCEL is set (enforced in
 *   env validation because the serverless filesystem is ephemeral).
 */
export function getStorageProvider(): IStorageProvider {
  const env = loadEnv();
  if (
    cachedStorageProvider &&
    (cachedDriver === env.STORAGE_DRIVER || cachedDriver === '__test__')
  ) {
    return cachedStorageProvider;
  }

  if (env.STORAGE_DRIVER === 'cloudinary') {
    cachedStorageProvider = new CloudinaryStorageProvider();
  } else if (env.STORAGE_DRIVER === 'local') {
    cachedStorageProvider = new LocalDiskStorageProvider();
  } else {
    throw new AppError({
      statusCode: 503,
      code: API_ERROR_CODES.INTERNAL_ERROR,
      messageAr:
        'درايفر التخزين المضبوط على السيرفر غير مدعوم؛ استخدم local للتطوير أو cloudinary للنشر على Vercel.',
    });
  }
  cachedDriver = env.STORAGE_DRIVER;
  return cachedStorageProvider;
}

/**
 * Provider for an already-stored file, by the provider name recorded on its
 * version row — so old local files stay readable after switching the
 * configured driver to Cloudinary (and vice versa in dev).
 */
export function getStorageProviderByName(
  providerName: string,
): IStorageProvider {
  const cached = providersByName.get(providerName);
  if (cached) return cached;
  let provider: IStorageProvider;
  if (providerName === 'CLOUDINARY') {
    provider = new CloudinaryStorageProvider();
  } else if (providerName === 'LOCAL') {
    provider = new LocalDiskStorageProvider();
  } else {
    throw new AppError({
      statusCode: 503,
      code: API_ERROR_CODES.INTERNAL_ERROR,
      messageAr: 'وحدة تخزين هذا الملف غير مدعومة على السيرفر الحالي.',
    });
  }
  providersByName.set(providerName, provider);
  return provider;
}

/** Test hook: inject a fake provider (direct-upload integration tests). */
export function setStorageProviderForTests(
  provider: IStorageProvider | null,
): void {
  cachedStorageProvider = provider;
  cachedDriver = provider ? '__test__' : null;
  if (provider) {
    providersByName.set(provider.providerName, provider);
  }
}

/** Test hook: forget the cached driver (env changes between suites). */
export function resetStorageProviderForTests(): void {
  cachedStorageProvider = null;
  cachedDriver = null;
  providersByName.clear();
}
