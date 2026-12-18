import mongoose from 'mongoose';

import { PAYMENT_RECORD_STATUSES, ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';
import { BatchModel } from '../batch/batch.model';
import { PaymentModel } from '../payment/payment.model';

type RoleFilter = 'user' | 'operator' | 'admin';
type BatchStatusFilter = 'open' | 'dispatched' | 'delivered' | 'cancelled';
type PaymentStatusFilter = 'VALID' | 'FAILED' | 'CANCELLED';

export interface AdminUserRow {
  id: string; name: string; email: string; image: string; role: RoleFilter; district: string; farmName: string; isVerified: boolean; createdAt: string | null;
}
export interface AdminBatchRow {
  id: string; image: string; title: string; cropName: string; category: string; district: string; harvestDate: string; soldKg: number; totalKg: number; availableKg: number; pricePerKg: number; status: string; operatorName: string; operatorEmail: string; farmName: string;
}
export interface AdminPaymentRow {
  id: string; tranId: string; buyerEmail: string; operatorEmail: string; cropName: string; batchTitle: string; amount: number; cardType: string; status: string; createdAt: string | null;
}
export interface AdminPaymentsResult { data: AdminPaymentRow[]; totalValidRevenue: number; }
export interface AdminStats {
  totalUsers: number;
  totalOperators: number;
  operatorsWaitingVerification: number;
  totalBatches: number;
  totalRevenueBdt: number;
  revenueByCategory: Array<{ category: string; revenue: number }>;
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

export async function listAdminBatches(status?: BatchStatusFilter): Promise<AdminBatchRow[]> {
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  const rows = await BatchModel.find(filter).sort({ createdAt: -1, _id: -1 }).lean<Array<Record<string, unknown>>>();
  return rows.map((row) => {
    const totalKg = typeof row.totalKg === 'number' ? row.totalKg : 0;
    const availableKg = typeof row.availableKg === 'number' ? row.availableKg : 0;
    return {
      id: String(row._id),
      image: typeof row.image === 'string' ? row.image : '',
      title: typeof row.title === 'string' ? row.title : '',
      cropName: typeof row.cropName === 'string' ? row.cropName : '',
      category: typeof row.category === 'string' ? row.category : '',
      district: typeof row.district === 'string' ? row.district : '',
      harvestDate: row.harvestDate instanceof Date ? row.harvestDate.toISOString() : '',
      soldKg: Math.max(0, totalKg - availableKg),
      totalKg,
      availableKg,
      pricePerKg: typeof row.pricePerKg === 'number' ? row.pricePerKg : 0,
      status: typeof row.status === 'string' ? row.status : '',
      operatorName: typeof row.operatorName === 'string' ? row.operatorName : '',
      operatorEmail: typeof row.operatorEmail === 'string' ? row.operatorEmail : '',
      farmName: typeof row.farmName === 'string' ? row.farmName : '',
    };
  });
}

export async function listAdminPayments(status?: PaymentStatusFilter): Promise<AdminPaymentsResult> {
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  const rows = await PaymentModel.find(filter).sort({ createdAt: -1, _id: -1 }).lean<Array<Record<string, unknown>>>();
  const data = rows.map((row) => ({
    id: String(row._id),
    tranId: typeof row.tranId === 'string' ? row.tranId : '',
    buyerEmail: typeof row.buyerEmail === 'string' ? row.buyerEmail : '',
    operatorEmail: typeof row.operatorEmail === 'string' ? row.operatorEmail : '',
    cropName: typeof row.cropName === 'string' ? row.cropName : '',
    batchTitle: typeof row.batchTitle === 'string' ? row.batchTitle : '',
    amount: typeof row.amount === 'number' ? row.amount : 0,
    cardType: typeof row.cardType === 'string' ? row.cardType : '',
    status: typeof row.status === 'string' ? row.status : '',
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
  }));

  const totalAgg = await PaymentModel.aggregate<{ totalValidRevenue: number }>([
    { $match: { status: PAYMENT_RECORD_STATUSES.valid } },
    { $group: { _id: null, totalValidRevenue: { $sum: '$amount' } } },
  ]);
  return { data, totalValidRevenue: totalAgg[0]?.totalValidRevenue ?? 0 };
}

export async function getAdminStats(): Promise<AdminStats> {
  const db = getDb();
  const [totalUsers, totalOperators, operatorsWaitingVerification, totalBatches, revenueAgg, revenueByCategory] = await Promise.all([
    db.collection('user').countDocuments({ role: ROLES.user }),
    db.collection('user').countDocuments({ role: ROLES.operator }),
    db.collection('user').countDocuments({ role: ROLES.operator, isVerified: { $ne: true } }),
    BatchModel.countDocuments({}),
    PaymentModel.aggregate<{ totalRevenueBdt: number }>([
      { $match: { status: PAYMENT_RECORD_STATUSES.valid } },
      { $group: { _id: null, totalRevenueBdt: { $sum: '$amount' } } },
    ]),
    PaymentModel.aggregate<{ category: string; revenue: number }>([
      { $match: { status: PAYMENT_RECORD_STATUSES.valid } },
      { $lookup: { from: 'batches', localField: 'batchId', foreignField: '_id', as: 'batch' } },
      { $unwind: '$batch' },
      { $group: { _id: '$batch.category', revenue: { $sum: '$amount' } } },
      { $sort: { revenue: -1, _id: 1 } },
      { $project: { _id: 0, category: '$_id', revenue: 1 } },
    ]),
  ]);

  return {
    totalUsers,
    totalOperators,
    operatorsWaitingVerification,
    totalBatches,
    totalRevenueBdt: revenueAgg[0]?.totalRevenueBdt ?? 0,
    revenueByCategory,
  };
}
