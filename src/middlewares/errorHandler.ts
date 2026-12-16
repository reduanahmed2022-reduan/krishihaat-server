import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';

function resolveStatus(error: unknown): number {
  if (error instanceof ApiError) {
    return error.statusCode;
  }

  if (error instanceof ZodError) {
    return 400;
  }

  return 500;
}

function resolveMessage(error: unknown, statusCode: number): string {
  if (error instanceof ApiError || error instanceof ZodError) {
    return error.message;
  }

  if (statusCode === 500 && env.NODE_ENV === 'production') {
    return 'Internal server error';
  }

  return error instanceof Error ? error.message : 'Unexpected error';
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  const statusCode = resolveStatus(error);

  if (statusCode === 500 && env.NODE_ENV !== 'production') {
    console.error('[error]', error instanceof Error ? error.message : 'Unknown error');
  }

  res.status(statusCode).json({
    success: false,
    message: resolveMessage(error, statusCode),
  });
};
