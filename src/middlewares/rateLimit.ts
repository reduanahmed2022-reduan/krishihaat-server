import type { RequestHandler } from 'express';

import { ApiError } from '../utils/ApiError';

type Bucket = { count: number; resetAt: number };

type RateLimitOptions = {
  windowMs: number;
  max: number;
  keyPrefix: string;
  message: string;
};

function getClientIp(req: Parameters<RequestHandler>[0]): string {
  // Trust only Express-resolved req.ip. Deployments behind a reverse proxy must set
  // TRUST_PROXY=1 (single hop) so Express derives req.ip safely; do not trust raw
  // X-Forwarded-For headers directly.
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  let lastCleanup = 0;

  return (req, _res, next) => {
    const now = Date.now();

    // Opportunistic cleanup of expired buckets to avoid unbounded growth.
    if (now - lastCleanup > options.windowMs) {
      lastCleanup = now;
      for (const [bucketKey, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(bucketKey);
      }
    }

    const userKey = req.authUser?.id ? `user:${req.authUser.id}` : `ip:${getClientIp(req)}`;
    const key = `${options.keyPrefix}:${userKey}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      next(new ApiError(429, options.message));
      return;
    }

    existing.count += 1;
    buckets.set(key, existing);
    next();
  };
}
