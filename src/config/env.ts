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
  STRIPE_SECRET_KEY: z.string().trim().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().trim().default(''),
  SSLCOMMERZ_STORE_ID: z.string().trim().default(''),
  SSLCOMMERZ_STORE_PASSWORD: z.string().trim().default(''),
  SSLCOMMERZ_IS_SANDBOX: z.string().trim().default('true'),
  PAYMENT_CALLBACK_BASE_URL: z.string().trim().default(''),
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

function isPlaceholderValue(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return true;
  return [
    'changeme',
    'change-me',
    'replace_me',
    'replace-me',
    'your_',
    'your-',
    '<',
    '>',
    'example.com',
    'example.org',
    'example.net',
    'placeholder',
    'xxxxx',
  ].some((token) => normalized.includes(token));
}

function isLocalHostName(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1' || normalized === '[::1]';
}

export function assertProductionPaymentConfig(env: Env): void {
  if (env.NODE_ENV !== 'production') return;

  const errors: string[] = [];

  const storeId = env.SSLCOMMERZ_STORE_ID.trim();
  const storePassword = env.SSLCOMMERZ_STORE_PASSWORD.trim();
  if (!storeId || isPlaceholderValue(storeId)) {
    errors.push('SSLCOMMERZ_STORE_ID must be set to a valid production credential.');
  }
  if (!storePassword || isPlaceholderValue(storePassword)) {
    errors.push('SSLCOMMERZ_STORE_PASSWORD must be set to a valid production credential.');
  }

  // Production must never silently run against the SSLCommerz sandbox.
  if (env.SSLCOMMERZ_IS_SANDBOX.trim().toLowerCase() !== 'false') {
    errors.push('SSLCOMMERZ_IS_SANDBOX must be "false" in production.');
  }

  const callbackBase = env.PAYMENT_CALLBACK_BASE_URL.trim();
  if (!callbackBase) {
    errors.push('PAYMENT_CALLBACK_BASE_URL must be set to a valid HTTPS URL in production.');
  } else {
    let parsed: URL;
    try {
      parsed = new URL(callbackBase);
    } catch {
      errors.push('PAYMENT_CALLBACK_BASE_URL must be a valid HTTPS URL in production.');
      parsed = undefined as unknown as URL;
    }

    if (parsed) {
      if (parsed.protocol !== 'https:') {
        errors.push('PAYMENT_CALLBACK_BASE_URL must use HTTPS in production.');
      }
      if (isLocalHostName(parsed.hostname)) {
        errors.push('PAYMENT_CALLBACK_BASE_URL must not point to localhost in production.');
      }
      if (isPlaceholderValue(callbackBase)) {
        errors.push('PAYMENT_CALLBACK_BASE_URL must not contain placeholder values in production.');
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production payment configuration:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  }
}

function assertHttpsOrigin(value: string, name: string, errors: string[]): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    errors.push(`${name} must be a valid HTTPS URL in production.`);
    return;
  }

  if (parsed.protocol !== 'https:') {
    errors.push(`${name} must use HTTPS in production.`);
  }
  if (isLocalHostName(parsed.hostname)) {
    errors.push(`${name} must not point to localhost in production.`);
  }
  if (parsed.hostname.includes('*')) {
    errors.push(`${name} must not use a wildcard hostname.`);
  }
  if (parsed.username || parsed.password) {
    errors.push(`${name} must not contain credentials.`);
  }
  if (isPlaceholderValue(value)) {
    errors.push(`${name} must not contain placeholder values in production.`);
  }
}

export function assertProductionAuthConfig(env: Env): void {
  if (env.NODE_ENV !== 'production') return;

  const errors: string[] = [];

  const secret = env.BETTER_AUTH_SECRET.trim();
  if (!secret || secret.length < 32 || isPlaceholderValue(secret)) {
    errors.push('BETTER_AUTH_SECRET must be a random secret of at least 32 characters.');
  }

  assertHttpsOrigin(env.BETTER_AUTH_URL.trim(), 'BETTER_AUTH_URL', errors);

  const clientOrigins = env.CLIENT_URL.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (clientOrigins.length === 0) {
    errors.push('CLIENT_URL must be set to the frontend origin in production.');
  }
  for (const origin of clientOrigins) {
    assertHttpsOrigin(origin, 'CLIENT_URL', errors);
  }

  const googleId = env.GOOGLE_CLIENT_ID.trim();
  const googleSecret = env.GOOGLE_CLIENT_SECRET.trim();
  if (Boolean(googleId) !== Boolean(googleSecret)) {
    errors.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured together.');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid production authentication configuration:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  }
}

function loadEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('\n');

    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  assertProductionPaymentConfig(result.data);
  assertProductionAuthConfig(result.data);
  return result.data;
}

export const env = loadEnv();
