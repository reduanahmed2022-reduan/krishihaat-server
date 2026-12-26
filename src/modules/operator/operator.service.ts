import { BATCH_STATUSES, ORDER_STATUSES } from '../../config/constants';
import type { AuthUser } from '../../types/auth';
import { BatchModel } from '../batch/batch.model';
import { OrderModel } from '../order/order.model';
import { PaymentModel } from '../payment/payment.model';
import { ACTIVE_SALE_PAYMENT_STATUSES, SOLD_ORDER_STATUSES, getRevenueSummary } from '../payment/payment.metrics';

export interface OperatorStats {
  totalBatches: number;
  openBatches: number;
  totalKgSold: number;
  totalRevenueBdt: number;
  grossRevenueBdt: number;
  netRevenueBdt: number;
  pendingOrders: number;
  availableKg: number;
}

export async function getOperatorStats(authUser: AuthUser): Promise<OperatorStats> {
  const operatorEmail = authUser.email.toLowerCase();

  const [batchAgg, kgAgg, revenue, pendingAgg] = await Promise.all([
    BatchModel.aggregate<{ totalBatches: number; openBatches: number; availableKg: number }>([
      { $match: { operatorEmail } },
      {
        $group: {
          _id: null,
          totalBatches: { $sum: 1 },
          openBatches: { $sum: { $cond: [{ $eq: ['$status', BATCH_STATUSES.open] }, 1, 0] } },
          availableKg: {
            $sum: {
              $cond: [{ $eq: ['$status', BATCH_STATUSES.open] }, '$availableKg', 0],
            },
          },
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
    OrderModel.aggregate<{ pendingOrders: number }>([
      { $match: { operatorEmail, status: ORDER_STATUSES.pending } },
      { $group: { _id: null, pendingOrders: { $sum: 1 } } },
    ]),
  ]);

  return {
    totalBatches: batchAgg[0]?.totalBatches ?? 0,
    openBatches: batchAgg[0]?.openBatches ?? 0,
    totalKgSold: kgAgg[0]?.totalKgSold ?? 0,
    // Kept for backward compatibility: the historical gross figure.
    totalRevenueBdt: revenue.grossRevenueBdt,
    grossRevenueBdt: revenue.grossRevenueBdt,
    netRevenueBdt: revenue.netRevenueBdt,
    pendingOrders: pendingAgg[0]?.pendingOrders ?? 0,
    availableKg: batchAgg[0]?.availableKg ?? 0,
  };
}

export async function getOperatorPayments(authUser: AuthUser): Promise<Array<{
  id: string;
  tranId: string;
  orderId: string;
  batchId: string;
  amount: number;
  status: string;
  cardType: string;
  cropName: string;
  buyerEmail: string;
  createdAt: Date;
}>> {
  const operatorEmail = authUser.email.toLowerCase();
  const rows = await PaymentModel.find({ operatorEmail }).sort({ createdAt: -1 }).lean<Array<Record<string, unknown>>>();
  return rows.map((row) => ({
    id: String(row._id),
    tranId: typeof row.tranId === 'string' ? row.tranId : '',
    orderId: String(row.orderId),
    batchId: String(row.batchId),
    amount: typeof row.amount === 'number' ? row.amount : 0,
    status: typeof row.status === 'string' ? row.status : '',
    cardType: typeof row.cardType === 'string' ? row.cardType : '',
    cropName: typeof row.cropName === 'string' ? row.cropName : '',
    buyerEmail: typeof row.buyerEmail === 'string' ? row.buyerEmail : '',
    createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(0),
  }));
}
