import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().trim().default(''),
  BETTER_AUTH_SECRET: z.string().trim().default(''),
  BETTER_AUTH_URL: z.string().url().default('http://localhost:5000'),
  CLIENT_URL: z.string().url().default('http://localhost:3000'),
  GOOGLE_CLIENT_ID: z.string().trim().default(''),
  GOOGLE_CLIENT_SECRET: z.string().trim().default(''),
  SSLCOMMERZ_STORE_ID: z.string().trim().default(''),
  SSLCOMMERZ_STORE_PASSWORD: z.string().trim().default(''),
  SSLCOMMERZ_IS_LIVE: z.enum(['true', 'false']).default('false'),
  GEMINI_API_KEY: z.string().trim().default(''),
  GEMINI_MODEL: z.string().trim().default(''),
  SEED_ADMIN_EMAIL: z.string().trim().default(''),
  SEED_ADMIN_PASSWORD: z.string().trim().default(''),
  SEED_OPERATOR_EMAIL: z.string().trim().default(''),
  SEED_OPERATOR_PASSWORD: z.string().trim().default(''),
  SEED_USER_EMAIL: z.string().trim().default(''),
  SEED_USER_PASSWORD: z.string().trim().default(''),
  TRUST_PROXY: z.string().trim().default(''),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (result.success) {
    return result.data;
  }

  const details = result.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'root'}: ${issue.message}`)
    .join('\n');

  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const env = loadEnv();

export function isSslCommerzLive(): boolean {
  return env.SSLCOMMERZ_IS_LIVE === 'true';
}
