import mongoose from 'mongoose';

import { PAYMENT_RECORD_STATUSES, ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';
import { BatchModel } from '../batch/batch.model';
import { OrderModel } from '../order/order.model';
import { PaymentModel } from '../payment/payment.model';
import {
  ACTIVE_SALE_PAYMENT_STATUSES,
  SOLD_ORDER_STATUSES,
  getRevenueSummary,
} from '../payment/payment.metrics';

type RoleFilter = 'user' | 'operator' | 'admin';
type BatchStatusFilter = 'open' | 'dispatched' | 'delivered' | 'cancelled';
type PaymentStatusFilter = 'VALID' | 'FAILED' | 'CANCELLED';

export interface AdminUserRow {
  id: string; name: string; email: string; image: string; role: RoleFilter; district: string; farmName: string; isVerified: boolean; isBlocked: boolean; createdAt: string | null;
}
export interface AdminBatchRow {
  id: string; image: string; title: string; cropName: string; category: string; district: string; harvestDate: string; soldKg: number; totalKg: number; availableKg: number; pricePerKg: number; status: string; operatorName: string; operatorEmail: string; farmName: string;
}
export interface AdminPaymentRow {
  id: string; tranId: string; buyerEmail: string; operatorEmail: string; cropName: string; batchTitle: string; amount: number; cardType: string; status: string; createdAt: string | null;
}
export interface AdminPaymentsResult { data: AdminPaymentRow[]; totalValidRevenue: number; netRevenueBdt: number; }
export interface AdminStats {
  totalUsers: number;
  totalOperators: number;
  operatorsWaitingVerification: number;
  totalBatches: number;
  totalOrders: number;
  totalRevenueBdt: number;
  grossRevenueBdt: number;
  netRevenueBdt: number;
  revenueByCategory: Array<{ category: string; revenue: number }>;
}

export interface AdminOrderRow {
  id: string;
  tranId: string;
  buyerName: string;
  buyerEmail: string;
  batchTitle: string;
  cropName: string;
  quantityKg: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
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
    projection: { _id: 1, id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, isBlocked: 1, createdAt: 1 },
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
    isBlocked: row.isBlocked === true,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
  }));
}

export interface AdminPaymentReviewRow {
  orderId: string;
  tranId: string;
  buyerEmail: string;
  amount: number;
  currency: string;
  riskLevel: string;
  riskTitle: string;
  recordedAt: string | null;
}

export async function listPaymentReviews(): Promise<AdminPaymentReviewRow[]> {
  const rows = await OrderModel.find({ 'paymentReview.status': 'pending' })
    .sort({ 'paymentReview.recordedAt': 1, _id: 1 })
    .lean<Array<Record<string, unknown>>>();

  return rows.map((row) => {
    const review = (row.paymentReview ?? {}) as Record<string, unknown>;
    return {
      orderId: String(row._id),
      tranId: typeof review.tranId === 'string' ? review.tranId : '',
      buyerEmail: typeof row.buyerEmail === 'string' ? row.buyerEmail : '',
      amount: typeof review.amount === 'number' ? review.amount : 0,
      currency: typeof review.currency === 'string' ? review.currency : 'BDT',
      riskLevel: typeof review.riskLevel === 'string' ? review.riskLevel : '',
      riskTitle: typeof review.riskTitle === 'string' ? review.riskTitle : '',
      recordedAt: review.recordedAt instanceof Date ? review.recordedAt.toISOString() : null,
    };
  });
}

function mapAdminUserRow(row: Record<string, unknown>): AdminUserRow {
  return {
    id: String(row._id),
    name: typeof row.name === 'string' ? row.name : '',
    email: typeof row.email === 'string' ? row.email : '',
    image: typeof row.image === 'string' ? row.image : '',
    role: toRole(row.role),
    district: typeof row.district === 'string' ? row.district : '',
    farmName: typeof row.farmName === 'string' ? row.farmName : '',
    isVerified: row.isVerified === true,
    isBlocked: row.isBlocked === true,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
  };
}

export async function setOperatorVerification(rawId: string, isVerified: boolean, adminId: string): Promise<AdminUserRow> {
  const userId = parseObjectId(rawId, 'user ID');
  if (userId.toHexString() === adminId) {
    throw ApiError.badRequest('You cannot change your own verification state.');
  }
  const user = await getDb().collection('user').findOne({ _id: userId }, { projection: { _id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, isBlocked: 1, createdAt: 1 } });
  if (!user) throw ApiError.notFound('User not found.');
  if (user.role !== ROLES.operator) {
    throw ApiError.badRequest('Only operator accounts can be verified or unverified.');
  }
  await getDb().collection('user').updateOne({ _id: userId }, { $set: { isVerified } });
  const updated = await getDb().collection('user').findOne({ _id: userId }, { projection: { _id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, isBlocked: 1, createdAt: 1 } });
  if (!updated) throw ApiError.notFound('User not found.');
  return mapAdminUserRow(updated);
}

export async function updateAdminUser(
  rawId: string,
  patch: { role?: RoleFilter; isBlocked?: boolean },
  adminId: string,
): Promise<AdminUserRow> {
  const userId = parseObjectId(rawId, 'user ID');
  if (userId.toHexString() === adminId) {
    if (patch.role && patch.role !== ROLES.admin) {
      throw ApiError.badRequest('You cannot change your own admin role.');
    }
    if (patch.isBlocked === true) {
      throw ApiError.badRequest('You cannot block your own account.');
    }
  }

  const user = await getDb().collection('user').findOne({ _id: userId }, { projection: { _id: 1, role: 1 } });
  if (!user) throw ApiError.notFound('User not found.');

  const update: Record<string, unknown> = {};
  if (patch.role) {
    if (![ROLES.user, ROLES.operator, ROLES.admin].includes(patch.role)) {
      throw ApiError.badRequest('Invalid role.');
    }
    update.role = patch.role;
    if (patch.role !== ROLES.operator) {
      // Keep verification meaningful only for operators.
      update.isVerified = false;
    }
  }
  if (typeof patch.isBlocked === 'boolean') {
    update.isBlocked = patch.isBlocked;
  }
  if (Object.keys(update).length === 0) {
    throw ApiError.badRequest('No valid user updates provided.');
  }

  await getDb().collection('user').updateOne({ _id: userId }, { $set: update });
  const updated = await getDb().collection('user').findOne(
    { _id: userId },
    { projection: { _id: 1, name: 1, email: 1, image: 1, role: 1, district: 1, farmName: 1, isVerified: 1, isBlocked: 1, createdAt: 1 } },
  );
  if (!updated) throw ApiError.notFound('User not found.');
  return mapAdminUserRow(updated);
}

export async function listAdminBatches(status?: BatchStatusFilter): Promise<AdminBatchRow[]> {
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  const [rows, soldRows] = await Promise.all([
    BatchModel.find(filter).sort({ createdAt: -1, _id: -1 }).lean<Array<Record<string, unknown>>>(),
    OrderModel.aggregate<{ _id: unknown; kg: number }>([
      {
        $match: {
          status: { $in: [...SOLD_ORDER_STATUSES] },
          paymentStatus: { $in: [...ACTIVE_SALE_PAYMENT_STATUSES] },
        },
      },
      { $group: { _id: '$batchId', kg: { $sum: '$quantityKg' } } },
    ]),
  ]);
  const soldByBatch = new Map(soldRows.map((row) => [String(row._id), row.kg]));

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
      soldKg: soldByBatch.get(String(row._id)) ?? 0,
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

  const revenue = await getRevenueSummary();
  return {
    data,
    // Kept for backward compatibility: the historical gross figure.
    totalValidRevenue: revenue.grossRevenueBdt,
    netRevenueBdt: revenue.netRevenueBdt,
  };
}

export async function getAdminStats(): Promise<AdminStats> {
  const db = getDb();
  const [totalUsers, totalOperators, operatorsWaitingVerification, totalBatches, totalOrders, revenue, revenueByCategory] = await Promise.all([
    // Match Manage Users basis (all user records), not only buyer-role users.
    db.collection('user').countDocuments({}),
    db.collection('user').countDocuments({ role: ROLES.operator }),
    db.collection('user').countDocuments({ role: ROLES.operator, isVerified: { $ne: true } }),
    BatchModel.countDocuments({}),
    OrderModel.countDocuments({}),
    getRevenueSummary(),
    PaymentModel.aggregate<{ category: string; revenue: number }>([
      { $match: { status: PAYMENT_RECORD_STATUSES.valid } },
      { $lookup: { from: 'batches', localField: 'batchId', foreignField: '_id', as: 'batch' } },
      { $unwind: { path: '$batch', preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $ifNull: ['$batch.category', 'Unknown'] }, revenue: { $sum: '$amount' } } },
      { $sort: { revenue: -1, _id: 1 } },
      { $project: { _id: 0, category: '$_id', revenue: 1 } },
    ]),
  ]);

  const categoryRevenueTotal = revenueByCategory.reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
  // Use the same VALID-payment basis as revenueByCategory so the chart sum matches Total Revenue.
  const grossRevenueBdt = categoryRevenueTotal;

  return {
    totalUsers,
    totalOperators,
    operatorsWaitingVerification,
    totalBatches,
    totalOrders,
    // Kept for backward compatibility: the historical gross figure.
    totalRevenueBdt: grossRevenueBdt,
    grossRevenueBdt,
    netRevenueBdt: grossRevenueBdt - (revenue.grossRevenueBdt - revenue.netRevenueBdt),
    revenueByCategory,
  };
}

export async function listAdminOrders(): Promise<AdminOrderRow[]> {
  const rows = await OrderModel.find({})
    .sort({ createdAt: -1, _id: -1 })
    .lean<Array<Record<string, unknown>>>();
  return rows.map((row) => ({
    id: String(row._id),
    tranId: typeof row.tranId === 'string' ? row.tranId : '',
    buyerName: typeof row.buyerName === 'string' ? row.buyerName : '',
    buyerEmail: typeof row.buyerEmail === 'string' ? row.buyerEmail : '',
    batchTitle: typeof row.batchTitle === 'string' ? row.batchTitle : '',
    cropName: typeof row.cropName === 'string' ? row.cropName : '',
    quantityKg: typeof row.quantityKg === 'number' ? row.quantityKg : 0,
    totalAmount: typeof row.totalAmount === 'number' ? row.totalAmount : 0,
    status: typeof row.status === 'string' ? row.status : '',
    paymentStatus: typeof row.paymentStatus === 'string' ? row.paymentStatus : '',
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : null,
  }));
}
