import mongoose from 'mongoose';

import { ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import type { AuthUser } from '../../types/auth';

interface UpdateProfileInput {
  name?: string;
  image?: string;
  phone?: string;
  district?: string;
  address?: string;
  farmName?: string;
}

interface UserRecord {
  _id: unknown;
  id?: string;
  email?: string;
  name?: string;
  image?: string | null;
  role?: string;
  phone?: string;
  district?: string;
  address?: string;
  farmName?: string;
  isVerified?: boolean;
  createdAt?: Date;
}

function toAuthUser(record: UserRecord): AuthUser & {
  image: string;
  phone: string;
  district: string;
  address: string;
  createdAt: string | null;
} {
  return {
    id: String(record.id ?? record._id),
    email: typeof record.email === 'string' ? record.email : '',
    name: typeof record.name === 'string' ? record.name : '',
    image: typeof record.image === 'string' ? record.image : '',
    role: record.role === ROLES.operator ? ROLES.operator : record.role === ROLES.admin ? ROLES.admin : ROLES.user,
    phone: typeof record.phone === 'string' ? record.phone : '',
    district: typeof record.district === 'string' ? record.district : '',
    address: typeof record.address === 'string' ? record.address : '',
    farmName: typeof record.farmName === 'string' ? record.farmName : '',
    isVerified: record.isVerified === true,
    createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : null,
  };
}

function buildLookup(userId: string): Record<string, unknown> {
  const orFilters: Record<string, unknown>[] = [{ id: userId }];
  if (mongoose.isValidObjectId(userId)) {
    orFilters.unshift({ _id: new mongoose.Types.ObjectId(userId) });
  }
  return { $or: orFilters };
}

export async function getCurrentUserProfile(userId: string) {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection is not available.');
  }

  const record = await db.collection<UserRecord>('user').findOne(buildLookup(userId), {
    projection: {
      _id: 1,
      id: 1,
      email: 1,
      name: 1,
      image: 1,
      role: 1,
      phone: 1,
      district: 1,
      address: 1,
      farmName: 1,
      isVerified: 1,
      createdAt: 1,
    },
  });

  if (!record) {
    throw ApiError.notFound('User not found.');
  }

  return toAuthUser(record);
}

export async function updateCurrentUserProfile(authUser: AuthUser, input: UpdateProfileInput) {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Database connection is not available.');
  }

  if (Object.keys(input).length === 0) {
    throw ApiError.badRequest('At least one profile field is required.');
  }

  if (input.farmName !== undefined && authUser.role !== ROLES.operator) {
    throw ApiError.forbidden('Only operators can update farm name.');
  }

  const update: Record<string, unknown> = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.image !== undefined) update.image = input.image;
  if (input.phone !== undefined) update.phone = input.phone;
  if (input.district !== undefined) update.district = input.district;
  if (input.address !== undefined) update.address = input.address;
  if (input.farmName !== undefined) update.farmName = input.farmName;

  const record = await db.collection<UserRecord>('user').findOneAndUpdate(
    buildLookup(authUser.id),
    { $set: update },
    {
      returnDocument: 'after',
      projection: {
        _id: 1,
        id: 1,
        email: 1,
        name: 1,
        image: 1,
        role: 1,
        phone: 1,
        district: 1,
        address: 1,
        farmName: 1,
        isVerified: 1,
        createdAt: 1,
      },
    },
  );

  if (!record) {
    throw ApiError.notFound('User not found.');
  }

  return toAuthUser(record as UserRecord);
}
