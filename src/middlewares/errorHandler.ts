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

  // Express body parsers (and other http-errors-based middleware) attach a
  // status/statusCode to their errors; honour 4xx/5xx instead of always 500.
  const candidate = error as { status?: unknown; statusCode?: unknown } | null;
  const status =
    typeof candidate?.status === 'number'
      ? candidate.status
      : typeof candidate?.statusCode === 'number'
        ? candidate.statusCode
        : undefined;

  if (status !== undefined && status >= 400 && status <= 599) {
    return status;
  }

  return 500;
}

function resolveMessage(error: unknown, statusCode: number): string {
  if (error instanceof ApiError || error instanceof ZodError) {
    return error.message;
  }

  // Never echo middleware/parser internals for client errors.
  if (statusCode === 413) {
    return 'Request body is too large.';
  }
  if (statusCode >= 400 && statusCode < 500) {
    return 'Invalid request.';
  }

  if (env.NODE_ENV === 'production') {
    return 'Internal server error';
  }

  return error instanceof Error ? error.message : 'Unexpected error';
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const statusCode = resolveStatus(error);

  if (statusCode >= 500 && env.NODE_ENV !== 'production') {
    console.error('[error]', error instanceof Error ? error.message : 'Unknown error');
  }

  res.status(statusCode).json({
    success: false,
    message: resolveMessage(error, statusCode),
  });
};
