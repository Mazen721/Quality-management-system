import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// Works from both src/config (tsx/vitest) and dist/config (compiled build).
const serverPackageRoot = path.resolve(currentDir, '../..');

// Only auto-load a local .env in real development runs. Test and production
// runs must receive explicit environment configuration so fail-fast
// validation is real (and Vitest never picks up server/.env implicitly).
if (!process.env.VITEST && (process.env.NODE_ENV ?? 'development') === 'development') {
  dotenv.config();
}

const optionalBooleanSchema = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === '') return undefined;
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
}, z.boolean().optional());

const trustProxySchema = z.preprocess((value) => {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    const lower = trimmed.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
  }
  return value;
}, z.union([z.boolean(), z.number().int().min(0)]).optional());

const cookieSameSiteSchema = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === '' ? undefined : normalized;
  }
  return value;
}, z.enum(['lax', 'strict', 'none']).optional());

function resolveLocalDir(configuredDir: string): string {
  return path.isAbsolute(configuredDir)
    ? configuredDir
    : path.resolve(serverPackageRoot, configuredDir);
}

function isWritableDirectory(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probePath = path.join(
      dirPath,
      `.qms-write-probe-${process.pid}-${Date.now()}`,
    );
    fs.writeFileSync(probePath, '');
    fs.rmSync(probePath, { force: true });
    return true;
  } catch {
    return false;
  }
}

function isPlaceholderSecret(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized.startsWith('dev-') || normalized.startsWith('replace-with-')
  );
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    // Set automatically by Vercel on serverless deployments.
    VERCEL: z.string().trim().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z.string().trim().default(''),
    JWT_ACCESS_SECRET: z.string().trim().default(''),
    JWT_REFRESH_SECRET: z.string().trim().default(''),
    JWT_ACCESS_EXPIRES_IN: z.string().trim().min(2).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().trim().min(2).default('7d'),
    CLIENT_URL: z.string().trim().default(''),
    // Reverse-proxy trust: number of hops or boolean. Defaults to 1 on
    // Vercel and false for direct/on-prem deployments unless configured.
    TRUST_PROXY: trustProxySchema,
    COOKIE_SECURE: optionalBooleanSchema,
    COOKIE_SAME_SITE: cookieSameSiteSchema,
    ENABLE_DEMO_LOGIN: optionalBooleanSchema,
    ALLOW_DEMO_LOGIN_IN_PROD: optionalBooleanSchema,
    // Legacy 001 platform routes (events, submissions, dashboards, reports).
    // Off by default in development/production; auto-enabled under vitest.
    ENABLE_LEGACY_001_ROUTES: optionalBooleanSchema,
    STORAGE_DRIVER: z.enum(['local', 'cloudinary', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().trim().min(1).default('./storage'),
    CLOUDINARY_CLOUD_NAME: z.string().trim().default(''),
    CLOUDINARY_API_KEY: z.string().trim().default(''),
    CLOUDINARY_API_SECRET: z.string().trim().default(''),
    CLOUDINARY_FOLDER: z.string().trim().min(1).default('mnu-quality'),
    SMTP_ENABLED: optionalBooleanSchema,
    SMTP_HOST: z.string().trim().default('localhost'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().trim().default(''),
    SMTP_PASS: z.string().default(''),
    SMTP_FROM: z
      .string()
      .trim()
      .default('مركز الجودة والاعتماد الأكاديمي <qms-noreply@mnu.edu.eg>'),
  })
  .superRefine((data, ctx) => {
    const isProduction = data.NODE_ENV === 'production';

    if (data.NODE_ENV !== 'test') {
      const secretFields = [
        'JWT_ACCESS_SECRET',
        'JWT_REFRESH_SECRET',
      ] as const;
      for (const field of secretFields) {
        const value = data[field];
        if (!value) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} must be explicitly set (at least 32 characters).`,
          });
        } else if (value.length < 32) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} must be at least 32 characters long.`,
          });
        } else if (isPlaceholderSecret(value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [field],
            message: `${field} must not use a dev- or replace-with- placeholder.`,
          });
        }
      }
      if (
        data.JWT_ACCESS_SECRET &&
        data.JWT_REFRESH_SECRET &&
        data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message:
            'JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET.',
        });
      }
    }

    if (!isProduction) {
      return;
    }

    if (!data.MONGODB_URI) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI must be explicitly set in production.',
      });
    }

    if (!data.CLIENT_URL || !isValidHttpUrl(data.CLIENT_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLIENT_URL'],
        message:
          'CLIENT_URL must be an explicit, valid http(s) URL in production.',
      });
    }

    if (data.STORAGE_DRIVER === 's3') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STORAGE_DRIVER'],
        message:
          'STORAGE_DRIVER=s3 is not implemented; use local or cloudinary.',
      });
    }

    if (data.STORAGE_DRIVER === 'cloudinary') {
      const missingKeys = [
        ['CLOUDINARY_CLOUD_NAME', data.CLOUDINARY_CLOUD_NAME],
        ['CLOUDINARY_API_KEY', data.CLOUDINARY_API_KEY],
        ['CLOUDINARY_API_SECRET', data.CLOUDINARY_API_SECRET],
      ]
        .filter(([, value]) => !value)
        .map(([key]) => key);
      if (missingKeys.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_DRIVER'],
          message: `STORAGE_DRIVER=cloudinary requires ${missingKeys.join(', ')}.`,
        });
      }
    }

    if (data.STORAGE_DRIVER === 'local') {
      const resolvedDir = resolveLocalDir(data.STORAGE_LOCAL_DIR);
      if (!isWritableDirectory(resolvedDir)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_LOCAL_DIR'],
          message: `STORAGE_LOCAL_DIR is not writable: ${resolvedDir}`,
        });
      }
    }

    if (data.ENABLE_DEMO_LOGIN === true && data.ALLOW_DEMO_LOGIN_IN_PROD !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ENABLE_DEMO_LOGIN'],
        message:
          'ENABLE_DEMO_LOGIN=true is rejected in production unless ALLOW_DEMO_LOGIN_IN_PROD=true is explicitly set.',
      });
    }
  })
  .transform((data) => {
    const isVercel = Boolean(data.VERCEL);
    const clientUrl = data.CLIENT_URL || 'http://localhost:5173';
    const isHttpsClient = (() => {
      try {
        return new URL(clientUrl).protocol === 'https:';
      } catch {
        return false;
      }
    })();

    const cookieSameSite =
      data.COOKIE_SAME_SITE ?? (isVercel ? 'none' : 'lax');
    const cookieSecure =
      data.COOKIE_SECURE ?? (isHttpsClient || cookieSameSite === 'none');

    let accessSecret = data.JWT_ACCESS_SECRET;
    let refreshSecret = data.JWT_REFRESH_SECRET;
    if (data.NODE_ENV === 'test') {
      // Tests may omit secrets; generate ephemeral distinct values per process.
      if (!accessSecret) accessSecret = crypto.randomBytes(32).toString('hex');
      if (!refreshSecret) {
        refreshSecret = crypto.randomBytes(32).toString('hex');
      }
      if (accessSecret === refreshSecret) {
        refreshSecret = crypto.randomBytes(32).toString('hex');
      }
    }

    return {
      ...data,
      MONGODB_URI:
        data.MONGODB_URI || 'mongodb://127.0.0.1:27017/mnu_qms',
      CLIENT_URL: clientUrl,
      JWT_ACCESS_SECRET: accessSecret,
      JWT_REFRESH_SECRET: refreshSecret,
      TRUST_PROXY: data.TRUST_PROXY ?? (isVercel ? 1 : false),
      COOKIE_SAME_SITE: cookieSameSite,
      COOKIE_SECURE: cookieSecure,
    };
  });

export type ServerEnv = z.infer<typeof envSchema>;

let cachedEnv: ServerEnv | null = null;

export function loadEnv(): ServerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid server environment configuration: ${details}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}

/** Test helper: allow repeated loadEnv() calls after mutating process.env. */
export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}

export const SERVER_PACKAGE_ROOT = serverPackageRoot;
