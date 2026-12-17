import mongoose, { type Types } from 'mongoose';

import { ApiError } from './ApiError';

export function parseObjectId(value: string, label = 'ID'): Types.ObjectId {
  if (!mongoose.isValidObjectId(value)) {
    throw ApiError.badRequest(`Invalid ${label}.`);
  }

  return new mongoose.Types.ObjectId(value);
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    error instanceof Error &&
    typeof (error as Error & { code?: unknown }).code === 'number' &&
    (error as Error & { code: number }).code === 11000
  );
}
