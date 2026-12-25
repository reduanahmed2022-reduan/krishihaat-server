// Pure helpers for BetterAuth cookie/origin configuration. Keeping them free of
// Express/Mongoose makes the deployment topology decisions testable.

export type AuthCookieSameSite = 'lax' | 'none' | 'strict';

export interface AuthCookiePolicy {
  sameSite: AuthCookieSameSite;
  secure: boolean;
  httpOnly: true;
  crossSite: boolean;
}

function hostnameOf(rawUrl: string): string {
  return new URL(rawUrl).hostname.toLowerCase();
}

const IPV4_PATTERN = /^\d{1,3}(\.\d{1,3}){3}$/;

// Common multi-label public suffixes. This is a heuristic only (no public suffix
// list dependency); an unknown suffix can only make us choose the more
// restrictive SameSite=None + Secure policy, never a weaker one.
const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'com.au', 'net.au', 'org.au',
  'co.in', 'com.bd', 'gov.bd', 'ac.bd',
  'com.br', 'co.jp', 'co.nz', 'co.za',
]);

function siteOf(hostname: string): string {
  if (hostname === 'localhost' || hostname.includes(':') || IPV4_PATTERN.test(hostname)) {
    return hostname;
  }
  const labels = hostname.split('.');
  if (labels.length <= 2) return hostname;
  const lastTwo = labels.slice(-2).join('.');
  return MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo;
}

// Two origins are the same site when their registrable domains match. This
// deliberately avoids a public-suffix dependency and any hardcoded production domain.
export function isSameSiteOrigin(firstUrl: string, secondUrl: string): boolean {
  return siteOf(hostnameOf(firstUrl)) === siteOf(hostnameOf(secondUrl));
}

export function resolveAuthCookiePolicy(input: {
  clientUrl: string;
  backendUrl: string;
  nodeEnv: string;
}): AuthCookiePolicy {
  const crossSite = !isSameSiteOrigin(input.clientUrl, input.backendUrl);
  // Local HTTP development stays on SameSite=Lax without Secure. A cross-site
  // deployment requires SameSite=None + Secure, and production always requires
  // Secure cookies.
  const secure = crossSite || input.nodeEnv === 'production';

  return {
    sameSite: crossSite ? 'none' : 'lax',
    secure,
    httpOnly: true,
    crossSite,
  };
}

export function parseTrustedOrigins(clientUrl: string): string[] {
  return clientUrl
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function resolveGoogleProvider(
  clientId: string,
  clientSecret: string,
): { clientId: string; clientSecret: string } | undefined {
  const id = clientId.trim();
  const secret = clientSecret.trim();
  if (!id && !secret) return undefined;
  if (!id || !secret) {
    throw new Error('Google OAuth requires both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.');
  }
  return { clientId: id, clientSecret: secret };
}

// BetterAuth serves its providers under the auth base path, so the Google
// redirect URI is always derived from the configured backend origin.
export function buildGoogleCallbackUrl(backendUrl: string): string {
  return `${backendUrl.replace(/\/+$/, '')}/api/auth/callback/google`;
}
