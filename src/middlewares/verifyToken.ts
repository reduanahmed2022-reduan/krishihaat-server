import type { RequestHandler } from 'express';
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

export function createVerifyToken(auth: Auth): RequestHandler {
  return async (req, _res, next) => {
    try {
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
      if (typeof payload.email === 'string' && payload.email.trim()) {
        orFilters.push({ email: payload.email.toLowerCase() });
      }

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
          },
        },
      );

      if (!user || typeof user.email !== 'string' || typeof user.name !== 'string') {
        throw ApiError.unauthorized('Invalid or expired authentication token.');
      }

      req.authUser = {
        id: String((user as { _id?: unknown; id?: unknown }).id ?? user._id),
        email: user.email,
        name: user.name,
        role: toSafeRole(user.role),
        farmName: typeof user.farmName === 'string' ? user.farmName : '',
        isVerified: user.isVerified === true,
      };

      next();
    } catch (error) {
      if (error instanceof ApiError) {
        next(error);
        return;
      }

      next(ApiError.unauthorized('Invalid or expired authentication token.'));
    }
  };
}
