import type { RequestHandler } from 'express';

import { parseTrustedOrigins } from '../config/authPolicy';
import { env } from '../config/env';

const allowedOrigins = parseTrustedOrigins(env.CLIENT_URL);

export const corsMiddleware: RequestHandler = (req, res, next) => {
  const origin = req.headers.origin;

  res.setHeader('Vary', 'Origin');

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    );
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
};
