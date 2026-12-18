import { API_ERROR_CODES } from '@qms/shared';
import { loadEnv } from '../../config/env.js';
import { AppError } from '../../utils/app-error.js';
import { logger } from '../../utils/logger.js';
import { CloudinaryStorageProvider } from './cloudinary.provider.js';
import { LocalDiskStorageProvider } from './local-disk.provider.js';
import type { IStorageProvider } from './storage.interface.js';

let cachedStorageProvider: IStorageProvider | null = null;
let cachedDriver: string | null = null;
const providersByName = new Map<string, IStorageProvider>();

/**
 * Storage driver selection by env:
 * - local (default): dev/tests, files under STORAGE_LOCAL_DIR.
 * - cloudinary: Vercel deployment once Mazen adds the keys. Until then the
 *   app boots on ephemeral local (/tmp) storage by his decision; uploads
 *   work but may be lost on redeploy, and files over Vercel's ~4.5 MB
 *   request-body cap cannot upload until Cloudinary is configured.
 */
export function getStorageProvider(): IStorageProvider {
  const env = loadEnv();
  if (
    cachedStorageProvider &&
    (cachedDriver === env.STORAGE_DRIVER || cachedDriver === '__test__')
  ) {
    return cachedStorageProvider;
  }

  if (
    env.STORAGE_DRIVER === 'cloudinary' &&
    env.CLOUDINARY_CLOUD_NAME &&
    env.CLOUDINARY_API_KEY &&
    env.CLOUDINARY_API_SECRET
  ) {
    cachedStorageProvider = new CloudinaryStorageProvider();
  } else if (env.STORAGE_DRIVER === 'cloudinary') {
    // Keys not added yet: boot anyway on ephemeral local storage.
    logger.warn(
      'STORAGE_DRIVER=cloudinary but CLOUDINARY_* keys are missing; falling back to ephemeral local storage.',
      { component: 'storage' },
    );
    cachedStorageProvider = new LocalDiskStorageProvider();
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
