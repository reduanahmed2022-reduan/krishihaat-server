import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimit } from '../dist/middlewares/rateLimit.js';
import { assertProductionPaymentConfig } from '../dist/config/env.js';

function makeReq(ip = '1.2.3.4', userId) {
  return { ip, socket: { remoteAddress: ip }, headers: {}, authUser: userId ? { id: userId } : undefined };
}

function runMiddleware(mw, req) {
  return new Promise((resolve) => {
    mw(req, {}, (err) => resolve(err || null));
  });
}

test('rateLimit allows requests under limit and blocks over limit per IP', async () => {
  const mw = createRateLimit({ windowMs: 60_000, max: 2, keyPrefix: 't', message: 'slow down' });
  const req = makeReq('10.0.0.1');
  assert.equal(await runMiddleware(mw, req), null);
  assert.equal(await runMiddleware(mw, req), null);
  const err = await runMiddleware(mw, req);
  assert.equal(err?.statusCode, 429);
  assert.equal(err?.message, 'slow down');
});

test('rateLimit does not trust raw x-forwarded-for when req.ip is set', async () => {
  const mw = createRateLimit({ windowMs: 60_000, max: 1, keyPrefix: 't2', message: 'slow down' });
  const reqA = { ip: '10.0.0.1', socket: { remoteAddress: '10.0.0.1' }, headers: { 'x-forwarded-for': '9.9.9.9' } };
  const reqB = { ip: '10.0.0.2', socket: { remoteAddress: '10.0.0.2' }, headers: { 'x-forwarded-for': '9.9.9.9' } };
  assert.equal(await runMiddleware(mw, reqA), null);
  // Different req.ip should be a different bucket even if spoofed header matches.
  assert.equal(await runMiddleware(mw, reqB), null);
});

test('rateLimit separates buckets by keyPrefix', async () => {
  const a = createRateLimit({ windowMs: 60_000, max: 1, keyPrefix: 'a', message: 'a' });
  const b = createRateLimit({ windowMs: 60_000, max: 1, keyPrefix: 'b', message: 'b' });
  const req = makeReq('10.0.0.3');
  assert.equal(await runMiddleware(a, req), null);
  assert.equal(await runMiddleware(b, req), null);
  assert.equal((await runMiddleware(a, req))?.statusCode, 429);
  assert.equal((await runMiddleware(b, req))?.statusCode, 429);
});

function baseEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    PORT: 5000,
    MONGODB_URI: '',
    BETTER_AUTH_SECRET: '',
    BETTER_AUTH_URL: 'https://api.krishihaat.com',
    CLIENT_URL: 'https://krishihaat.com',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    STRIPE_SECRET_KEY: '',
    STRIPE_WEBHOOK_SECRET: '',
    SSLCOMMERZ_STORE_ID: 'live_store',
    SSLCOMMERZ_STORE_PASSWORD: 'live_password',
    SSLCOMMERZ_IS_SANDBOX: 'false',
    PAYMENT_CALLBACK_BASE_URL: 'https://api.krishihaat.com',
    GEMINI_API_KEY: '',
    GEMINI_MODEL: '',
    SEED_ADMIN_EMAIL: '',
    SEED_ADMIN_PASSWORD: '',
    SEED_OPERATOR_EMAIL: '',
    SEED_OPERATOR_PASSWORD: '',
    SEED_USER_EMAIL: '',
    SEED_USER_PASSWORD: '',
    TRUST_PROXY: '1',
    ...overrides,
  };
}

test('production payment env validation accepts valid HTTPS config', () => {
  assert.doesNotThrow(() => assertProductionPaymentConfig(baseEnv()));
});

test('production payment env validation rejects missing/placeholder credentials and bad callback URL', () => {
  assert.throws(() => assertProductionPaymentConfig(baseEnv({ SSLCOMMERZ_STORE_ID: '' })), /SSLCOMMERZ_STORE_ID/);
  assert.throws(() => assertProductionPaymentConfig(baseEnv({ SSLCOMMERZ_STORE_PASSWORD: 'replace-me' })), /SSLCOMMERZ_STORE_PASSWORD/);
  assert.throws(() => assertProductionPaymentConfig(baseEnv({ PAYMENT_CALLBACK_BASE_URL: 'http://api.example.com' })), /HTTPS/);
  assert.throws(() => assertProductionPaymentConfig(baseEnv({ PAYMENT_CALLBACK_BASE_URL: 'https://localhost:5000' })), /localhost/);
  assert.throws(() => assertProductionPaymentConfig(baseEnv({ PAYMENT_CALLBACK_BASE_URL: 'not-a-url' })), /valid HTTPS URL/);
});

test('production payment env validation rejects sandbox mode', () => {
  assert.throws(
    () => assertProductionPaymentConfig(baseEnv({ SSLCOMMERZ_IS_SANDBOX: 'true' })),
    /SSLCOMMERZ_IS_SANDBOX/,
  );
  assert.throws(
    () => assertProductionPaymentConfig(baseEnv({ SSLCOMMERZ_IS_SANDBOX: '' })),
    /SSLCOMMERZ_IS_SANDBOX/,
  );
  assert.doesNotThrow(() => assertProductionPaymentConfig(baseEnv({ SSLCOMMERZ_IS_SANDBOX: 'FALSE' })));
});

test('non-production env skips strict payment validation', () => {
  assert.doesNotThrow(() => assertProductionPaymentConfig(baseEnv({ NODE_ENV: 'development', SSLCOMMERZ_STORE_ID: '', PAYMENT_CALLBACK_BASE_URL: '' })));
  assert.doesNotThrow(() => assertProductionPaymentConfig(baseEnv({ NODE_ENV: 'test', SSLCOMMERZ_STORE_ID: '', PAYMENT_CALLBACK_BASE_URL: '' })));
});
