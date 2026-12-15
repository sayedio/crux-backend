import { existsSync } from 'node:fs';
import { z } from 'zod';

// Node >= 21.7 can load .env natively (no dotenv). Real environment variables always win.
if (existsSync('.env')) process.loadEnvFile('.env');

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1, { error: 'MONGODB_URI is required' }),
  JWT_ACCESS_SECRET: z.string().min(32, { error: 'JWT_ACCESS_SECRET must be at least 32 characters' }),
  JWT_ISSUER: z.string().default('doctor-tracker-api'),
  JWT_AUDIENCE: z.string().default('doctor-tracker-web'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(7),
  REFRESH_TOKEN_REMEMBER_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  COOKIE_SECURE: z.stringbool().default(true),
  COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().min(1).default(365),
  API_DOCS_ENABLED: z.stringbool().default(false),
  RATE_LIMIT_MULTIPLIER: z.coerce.number().positive().default(1),
});

export type Env = z.output<typeof EnvSchema>;

function loadEnv(): Env {
  const result = EnvSchema.safeParse(process.env);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
  process.stderr.write(`Invalid environment configuration:\n${lines.join('\n')}\n`);
  process.exit(1);
}

export const env: Env = loadEnv();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
/** True when running as a serverless function on Vercel (no long-lived listener). */
export const isVercel = Boolean(process.env['VERCEL']);
export const corsOrigins: string[] = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
