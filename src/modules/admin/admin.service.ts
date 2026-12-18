import mongoose from 'mongoose';

import { ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';

type RoleFilter = 'user' | 'operator' | 'admin';

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  image: string;
  role: RoleFilter;
  district: string;
  farmName: string;
  isVerified: boolean;
  createdAt: string | null;
}

function getDb() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database connection is not available.');
  return db;
}

function toRole(value: unknown): RoleFilter {
  if (value === ROLES.operator || value === ROLES.admin) return value;
  return ROLES.user;
}

export async function listAdminUsers(role?: RoleFilter): Promise<AdminUserRow[]> {
  const filter: Record<string, unknown> = {};
  if (role) filter.role = role;
  const rows = await getDb().collection('user').find(filter, {
    projection: { _id: 1, id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, createdAt: 1 },
  }).sort({ createdAt: -1, _id: -1 }).toArray();

  return rows.map((row) => ({
    id: String(row._id),
    name: typeof row.name === 'string' ? row.name : '',
    email: typeof row.email === 'string' ? row.email : '',
    image: typeof row.image === 'string' ? row.image : '',
    role: toRole(row.role),
    district: typeof row.district === 'string' ? row.district : '',
    farmName: typeof row.farmName === 'string' ? row.farmName : '',
    isVerified: row.isVerified === true,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
  }));
}

export async function setOperatorVerification(rawId: string, isVerified: boolean, adminId: string): Promise<AdminUserRow> {
  const userId = parseObjectId(rawId, 'user ID');
  if (userId.toHexString() === adminId) {
    throw ApiError.badRequest('You cannot change your own verification state.');
  }

  const user = await getDb().collection('user').findOne({ _id: userId }, { projection: { _id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, createdAt: 1 } });
  if (!user) throw ApiError.notFound('User not found.');
  if (user.role !== ROLES.operator) {
    throw ApiError.badRequest('Only operator accounts can be verified or unverified.');
  }

  await getDb().collection('user').updateOne({ _id: userId }, { $set: { isVerified } });
  const updated = await getDb().collection('user').findOne({ _id: userId }, { projection: { _id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, createdAt: 1 } });
  if (!updated) throw ApiError.notFound('User not found.');

  return {
    id: String(updated._id),
    name: typeof updated.name === 'string' ? updated.name : '',
    email: typeof updated.email === 'string' ? updated.email : '',
    image: typeof updated.image === 'string' ? updated.image : '',
    role: toRole(updated.role),
    district: typeof updated.district === 'string' ? updated.district : '',
    farmName: typeof updated.farmName === 'string' ? updated.farmName : '',
    isVerified: updated.isVerified === true,
    createdAt: updated.createdAt instanceof Date ? updated.createdAt.toISOString() : null,
  };
}
