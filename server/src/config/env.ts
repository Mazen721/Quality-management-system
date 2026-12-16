import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    // Set automatically by Vercel on serverless deployments.
    VERCEL: z.string().trim().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z
      .string()
      .trim()
      .min(1)
      .default('mongodb://127.0.0.1:27017/mnu_qms'),
    JWT_ACCESS_SECRET: z
      .string()
      .min(16)
      .default('dev-access-secret-replace-in-production-64chars'),
    JWT_REFRESH_SECRET: z
      .string()
      .min(16)
      .default('dev-refresh-secret-replace-in-production-64chars'),
    JWT_ACCESS_EXPIRES_IN: z.string().trim().min(2).default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().trim().min(2).default('7d'),
    CLIENT_URL: z.string().trim().min(1).default('http://localhost:5173'),
    ENABLE_DEMO_LOGIN: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true'),
    STORAGE_DRIVER: z.enum(['local', 'cloudinary', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().trim().min(1).default('./storage'),
    CLOUDINARY_CLOUD_NAME: z.string().trim().default(''),
    CLOUDINARY_API_KEY: z.string().trim().default(''),
    CLOUDINARY_API_SECRET: z.string().trim().default(''),
    CLOUDINARY_FOLDER: z.string().trim().min(1).default('mnu-quality'),
    SMTP_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true'),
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
    if (data.STORAGE_DRIVER === 'cloudinary') {
      for (const key of [
        'CLOUDINARY_CLOUD_NAME',
        'CLOUDINARY_API_KEY',
        'CLOUDINARY_API_SECRET',
      ] as const) {
        if (!data[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} must be set when STORAGE_DRIVER=cloudinary.`,
          });
        }
      }
    }

    if (data.VERCEL && data.STORAGE_DRIVER !== 'cloudinary') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['STORAGE_DRIVER'],
        message:
          'STORAGE_DRIVER must be cloudinary on Vercel; the serverless filesystem is ephemeral.',
      });
    }

    if (data.NODE_ENV !== 'production') {
      return;
    }

    if (data.JWT_ACCESS_SECRET.startsWith('dev-')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must be explicitly set in production.',
      });
    }

    if (data.JWT_REFRESH_SECRET.startsWith('dev-')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be explicitly set in production.',
      });
    }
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
