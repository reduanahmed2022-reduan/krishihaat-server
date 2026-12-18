import { BATCH_STATUSES, ORDER_STATUSES, PAYMENT_RECORD_STATUSES, PAYMENT_STATUSES } from '../../config/constants';
import type { AuthUser } from '../../types/auth';
import { BatchModel } from '../batch/batch.model';
import { OrderModel } from '../order/order.model';
import { PaymentModel } from '../payment/payment.model';

export interface OperatorStats {
  totalBatches: number;
  openBatches: number;
  totalKgSold: number;
  totalRevenueBdt: number;
}

const SOLD_ORDER_STATUSES = [ORDER_STATUSES.confirmed, ORDER_STATUSES.dispatched, ORDER_STATUSES.delivered];

export async function getOperatorStats(authUser: AuthUser): Promise<OperatorStats> {
  const operatorEmail = authUser.email.toLowerCase();

  const [batchAgg, kgAgg, revenueAgg] = await Promise.all([
    BatchModel.aggregate<{ totalBatches: number; openBatches: number }>([
      { $match: { operatorEmail } },
      {
        $group: {
          _id: null,
          totalBatches: { $sum: 1 },
          openBatches: { $sum: { $cond: [{ $eq: ['$status', BATCH_STATUSES.open] }, 1, 0] } },
        },
      },
    ]),
    OrderModel.aggregate<{ totalKgSold: number }>([
      { $match: { operatorEmail, paymentStatus: PAYMENT_STATUSES.paid, status: { $in: SOLD_ORDER_STATUSES } } },
      { $group: { _id: null, totalKgSold: { $sum: '$quantityKg' } } },
    ]),
    PaymentModel.aggregate<{ totalRevenueBdt: number }>([
      { $match: { status: PAYMENT_RECORD_STATUSES.valid } },
      { $lookup: { from: 'batches', localField: 'batchId', foreignField: '_id', as: 'batch' } },
      { $unwind: '$batch' },
      { $match: { 'batch.operatorEmail': operatorEmail } },
      { $group: { _id: null, totalRevenueBdt: { $sum: '$amount' } } },
    ]),
  ]);

  return {
    totalBatches: batchAgg[0]?.totalBatches ?? 0,
    openBatches: batchAgg[0]?.openBatches ?? 0,
    totalKgSold: kgAgg[0]?.totalKgSold ?? 0,
    totalRevenueBdt: revenueAgg[0]?.totalRevenueBdt ?? 0,
  };
}
