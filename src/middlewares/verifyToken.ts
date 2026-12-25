import type { Request, RequestHandler } from 'express';
import mongoose from 'mongoose';

import type { Auth } from '../config/auth';
import { ROLES, type Role } from '../config/constants';
import { ApiError } from '../utils/ApiError';

interface JwtPayload {
  sub?: string;
  email?: string;
}

interface UserRecord {
  _id: unknown;
  id?: unknown;
  email?: string;
  name?: string;
  role?: string;
  farmName?: string;
  isVerified?: boolean;
}

const VALID_ROLES = new Set<string>(Object.values(ROLES));

function parseBearerToken(header: string | undefined): string {
  if (!header) {
    throw ApiError.unauthorized('Authentication token is required.');
  }

  const [scheme, token, ...rest] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length > 0) {
    throw ApiError.unauthorized('Invalid authentication token.');
  }

  return token;
}

function toSafeRole(value: unknown): Role {
  return typeof value === 'string' && VALID_ROLES.has(value) ? (value as Role) : ROLES.user;
}

function resolveUserId(record: UserRecord): string {
  if (typeof record.id === 'string' && record.id.trim()) {
    return record.id;
  }
  if (record._id instanceof mongoose.Types.ObjectId) {
    return record._id.toHexString();
  }
  if (typeof record._id === 'string') {
    return record._id;
  }
  return '';
}

async function verifyRequest(auth: Auth, req: Request): Promise<void> {
  const token = parseBearerToken(req.header('authorization'));

  const result = (await auth.api.verifyJWT({
    body: { token },
  })) as { payload?: JwtPayload | null } | null;

  const payload = result?.payload;
  if (!payload?.sub) {
    throw ApiError.unauthorized('Invalid or expired authentication token.');
  }

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection is not available.');
  }

  const objectId = mongoose.isValidObjectId(payload.sub)
    ? new mongoose.Types.ObjectId(payload.sub)
    : null;

  const orFilters: Record<string, unknown>[] = [{ id: payload.sub }];
  if (objectId) {
    orFilters.unshift({ _id: objectId });
  }
  // The JWT subject is the only identity key. The email claim is informational:
  // matching by email could authenticate a different account after email reuse.

  const user = await db.collection<UserRecord>('user').findOne(
    { $or: orFilters },
    {
      projection: {
        _id: 1,
        id: 1,
        email: 1,
        name: 1,
        role: 1,
        farmName: 1,
        isVerified: 1,
        isBlocked: 1,
      },
    },
  );

  const userId = user ? resolveUserId(user) : '';
  if (!user || !userId || typeof user.email !== 'string' || typeof user.name !== 'string') {
    throw ApiError.unauthorized('Invalid or expired authentication token.');
  }
  if ((user as Record<string, unknown>).isBlocked === true) {
    throw ApiError.forbidden('Your account has been blocked. Please contact support.');
  }

  req.authUser = {
    id: userId,
    email: user.email,
    name: user.name,
    role: toSafeRole(user.role),
    farmName: typeof user.farmName === 'string' ? user.farmName : '',
    isVerified: user.isVerified === true,
  };
}

function isAuthenticationFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    message.includes('token') ||
    message.includes('jwt') ||
    message.includes('unauthorized') ||
    message.includes('expired') ||
    message.includes('signature') ||
    message.includes('malformed')
  );
}

export function createVerifyToken(auth: Auth): RequestHandler {
  return (req, _res, next) => {
    void verifyRequest(auth, req)
      .then(() => next())
      .catch((error: unknown) => {
        if (error instanceof ApiError) {
          next(error);
          return;
        }
        if (isAuthenticationFailure(error)) {
          next(ApiError.unauthorized('Invalid or expired authentication token.'));
          return;
        }
        // Unexpected server/database failure: let central error handler return 5xx.
        next(error);
      });
  };
}
