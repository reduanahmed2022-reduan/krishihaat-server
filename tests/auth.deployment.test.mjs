import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildGoogleCallbackUrl,
  isSameSiteOrigin,
  parseTrustedOrigins,
  resolveAuthCookiePolicy,
  resolveGoogleProvider,
} from '../dist/config/authPolicy.js';
import { assertProductionAuthConfig } from '../dist/config/env.js';
import { corsMiddleware } from '../dist/middlewares/cors.js';

function authEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    BETTER_AUTH_SECRET: 'a'.repeat(48),
    BETTER_AUTH_URL: 'https://api.krishihaat.test',
    CLIENT_URL: 'https://www.krishihaat.test',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    ...overrides,
  };
}

function runCors(origin, method = 'GET') {
  const headers = {};
  let statusCode = null;
  let nextCalled = false;
  const req = { headers: origin ? { origin } : {}, method };
  const res = {
    setHeader: (name, value) => {
      headers[name.toLowerCase()] = value;
    },
    status: (code) => {
      statusCode = code;
      return { end: () => {} };
    },
  };

  corsMiddleware(req, res, () => {
    nextCalled = true;
  });

  return { headers, statusCode, nextCalled };
}

// ---------------------------------------------------------------------------
// Cookie policy
// ---------------------------------------------------------------------------

test('local HTTP development keeps SameSite=Lax without Secure', () => {
  const policy = resolveAuthCookiePolicy({
    clientUrl: 'http://localhost:3000',
    backendUrl: 'http://localhost:5001',
    nodeEnv: 'development',
  });
  assert.deepEqual(policy, { sameSite: 'lax', secure: false, httpOnly: true, crossSite: false });
});

test('split-origin HTTPS production uses SameSite=None with Secure', () => {
  const policy = resolveAuthCookiePolicy({
    clientUrl: 'https://krishihaat-client.test',
    backendUrl: 'https://krishihaat-api.test',
    nodeEnv: 'production',
  });
  assert.deepEqual(policy, { sameSite: 'none', secure: true, httpOnly: true, crossSite: true });
});

test('same-site subdomain production keeps SameSite=Lax but forces Secure', () => {
  const policy = resolveAuthCookiePolicy({
    clientUrl: 'https://www.example.com',
    backendUrl: 'https://api.example.com',
    nodeEnv: 'production',
  });
  assert.deepEqual(policy, { sameSite: 'lax', secure: true, httpOnly: true, crossSite: false });
});

test('production is always Secure even on one host', () => {
  const policy = resolveAuthCookiePolicy({
    clientUrl: 'https://api.example.com',
    backendUrl: 'https://api.example.com',
    nodeEnv: 'production',
  });
  assert.equal(policy.secure, true);
  assert.equal(policy.sameSite, 'lax');
  assert.equal(policy.crossSite, false);
});

test('same-site detection compares hostnames only', () => {
  assert.equal(isSameSiteOrigin('https://www.example.com', 'https://api.example.com'), true);
  assert.equal(isSameSiteOrigin('http://localhost:3000', 'http://localhost:5001'), true);
  assert.equal(isSameSiteOrigin('https://a.example.com', 'https://b.other.com'), false);
});

// ---------------------------------------------------------------------------
// Origins and Google provider
// ---------------------------------------------------------------------------

test('trusted origins are parsed without wildcard expansion', () => {
  assert.deepEqual(parseTrustedOrigins(' https://one.example.com , https://two.example.com '), [
    'https://one.example.com',
    'https://two.example.com',
  ]);
  assert.deepEqual(parseTrustedOrigins(''), []);
});

test('CORS allows only the configured origin and never wildcards credentialed requests', () => {
  const allowed = runCors('http://localhost:3000');
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  assert.notEqual(allowed.headers['access-control-allow-origin'], '*');
  assert.equal(allowed.nextCalled, true);

  const untrusted = runCors('https://evil.example.com');
  assert.equal(untrusted.headers['access-control-allow-origin'], undefined);
  assert.equal(untrusted.headers['access-control-allow-credentials'], undefined);

  const preflight = runCors('http://localhost:3000', 'OPTIONS');
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.nextCalled, false);
});

test('Google provider is enabled only with a complete credential pair', () => {
  assert.deepEqual(resolveGoogleProvider('id', 'secret'), { clientId: 'id', clientSecret: 'secret' });
  assert.equal(resolveGoogleProvider('', ''), undefined);
  assert.throws(() => resolveGoogleProvider('id', ''), /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/);
  assert.throws(() => resolveGoogleProvider('', 'secret'), /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/);
});

test('Google callback URL derives from the backend origin', () => {
  assert.equal(
    buildGoogleCallbackUrl('http://localhost:5001'),
    'http://localhost:5001/api/auth/callback/google',
  );
  assert.equal(
    buildGoogleCallbackUrl('https://api.example.com/'),
    'https://api.example.com/api/auth/callback/google',
  );
});

// ---------------------------------------------------------------------------
// Production environment validation
// ---------------------------------------------------------------------------

test('valid production auth configuration is accepted', () => {
  assert.doesNotThrow(() => assertProductionAuthConfig(authEnv()));
});

test('production auth configuration rejects missing or weak secrets', () => {
  assert.throws(() => assertProductionAuthConfig(authEnv({ BETTER_AUTH_SECRET: '' })), /BETTER_AUTH_SECRET/);
  assert.throws(() => assertProductionAuthConfig(authEnv({ BETTER_AUTH_SECRET: 'short' })), /BETTER_AUTH_SECRET/);
  assert.throws(() => assertProductionAuthConfig(authEnv({ BETTER_AUTH_SECRET: 'replace-me'.repeat(4) })), /BETTER_AUTH_SECRET/);
});

test('production auth configuration requires HTTPS non-local origins', () => {
  assert.throws(() => assertProductionAuthConfig(authEnv({ BETTER_AUTH_URL: 'http://api.example.com' })), /HTTPS/);
  assert.throws(() => assertProductionAuthConfig(authEnv({ CLIENT_URL: 'https://localhost:3000' })), /localhost/);
  assert.throws(() => assertProductionAuthConfig(authEnv({ CLIENT_URL: 'https://*.example.com' })), /wildcard/);
  assert.throws(() => assertProductionAuthConfig(authEnv({ CLIENT_URL: 'not-a-url' })), /valid HTTPS URL/);
});

test('production auth configuration rejects a half-configured Google provider', () => {
  assert.throws(() => assertProductionAuthConfig(authEnv({ GOOGLE_CLIENT_SECRET: '' })), /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/);
});

test('auth validation is skipped outside production', () => {
  assert.doesNotThrow(() =>
    assertProductionAuthConfig(
      authEnv({ NODE_ENV: 'development', BETTER_AUTH_SECRET: '', BETTER_AUTH_URL: 'http://localhost:5001', CLIENT_URL: 'http://localhost:3000' }),
    ),
  );
});
