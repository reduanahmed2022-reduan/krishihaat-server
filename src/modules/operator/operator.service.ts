import { BATCH_STATUSES } from '../../config/constants';
import type { AuthUser } from '../../types/auth';
import { BatchModel } from '../batch/batch.model';
import { OrderModel } from '../order/order.model';
import { ACTIVE_SALE_PAYMENT_STATUSES, SOLD_ORDER_STATUSES, getRevenueSummary } from '../payment/payment.metrics';

export interface OperatorStats {
  totalBatches: number;
  openBatches: number;
  totalKgSold: number;
  totalRevenueBdt: number;
  grossRevenueBdt: number;
  netRevenueBdt: number;
}

export async function getOperatorStats(authUser: AuthUser): Promise<OperatorStats> {
  const operatorEmail = authUser.email.toLowerCase();

  const [batchAgg, kgAgg, revenue] = await Promise.all([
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
      {
        $match: {
          operatorEmail,
          paymentStatus: { $in: [...ACTIVE_SALE_PAYMENT_STATUSES] },
          status: { $in: [...SOLD_ORDER_STATUSES] },
        },
      },
      { $group: { _id: null, totalKgSold: { $sum: '$quantityKg' } } },
    ]),
    getRevenueSummary({ operatorEmail }),
  ]);

  return {
    totalBatches: batchAgg[0]?.totalBatches ?? 0,
    openBatches: batchAgg[0]?.openBatches ?? 0,
    totalKgSold: kgAgg[0]?.totalKgSold ?? 0,
    // Kept for backward compatibility: the historical gross figure.
    totalRevenueBdt: revenue.grossRevenueBdt,
    grossRevenueBdt: revenue.grossRevenueBdt,
    netRevenueBdt: revenue.netRevenueBdt,
  };
}
