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
  const forwarded = req.headers['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof first === 'string' && first.trim()) {
    return first.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();

  return (req, _res, next) => {
    const now = Date.now();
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
