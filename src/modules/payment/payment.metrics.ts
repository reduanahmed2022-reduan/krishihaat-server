import type { Types } from 'mongoose';

import { ORDER_STATUSES, PAYMENT_RECORD_STATUSES, PAYMENT_STATUSES } from '../../config/constants';
import { OrderModel } from '../order/order.model';
import { PaymentModel } from './payment.model';

// Orders in a fulfillment state that can represent a completed sale.
export const SOLD_ORDER_STATUSES = [
  ORDER_STATUSES.confirmed,
  ORDER_STATUSES.dispatched,
  ORDER_STATUSES.delivered,
] as const;

// Captured money that has not been refunded yet. A pending refund still counts
// until the refund is actually completed (refunded is excluded).
export const ACTIVE_SALE_PAYMENT_STATUSES = [
  PAYMENT_STATUSES.paid,
  PAYMENT_STATUSES.refundPending,
] as const;

export interface SoldLike {
  status?: unknown;
  paymentStatus?: unknown;
}

export function orderCountsAsSold(order: SoldLike): boolean {
  return (
    typeof order.status === 'string' &&
    (SOLD_ORDER_STATUSES as readonly string[]).includes(order.status) &&
    typeof order.paymentStatus === 'string' &&
    (ACTIVE_SALE_PAYMENT_STATUSES as readonly string[]).includes(order.paymentStatus)
  );
}

export interface RevenueScope {
  batchId?: Types.ObjectId;
  operatorEmail?: string;
}

export interface RevenueSummary {
  grossRevenueBdt: number;
  netRevenueBdt: number;
}

function scopeFilter(scope: RevenueScope): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (scope.batchId) filter.batchId = scope.batchId;
  if (scope.operatorEmail) filter.operatorEmail = scope.operatorEmail.toLowerCase();
  return filter;
}

// Gross revenue = every successfully captured payment, before refunds.
export async function getGrossRevenueBdt(scope: RevenueScope = {}): Promise<number> {
  const result = await PaymentModel.aggregate<{ total: number }>([
    { $match: { status: PAYMENT_RECORD_STATUSES.valid, ...scopeFilter(scope) } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return result[0]?.total ?? 0;
}

// Completed refunds only. Pending refunds are intentionally not subtracted.
export async function getCompletedRefundBdt(scope: RevenueScope = {}): Promise<number> {
  const result = await OrderModel.aggregate<{ total: number }>([
    {
      $match: {
        paymentStatus: PAYMENT_STATUSES.refunded,
        'refund.amount': { $exists: true },
        ...scopeFilter(scope),
      },
    },
    { $group: { _id: null, total: { $sum: '$refund.amount' } } },
  ]);
  return result[0]?.total ?? 0;
}

// Net revenue = gross captured payments - completed refunds.
export async function getRevenueSummary(scope: RevenueScope = {}): Promise<RevenueSummary> {
  const [grossRevenueBdt, refundedBdt] = await Promise.all([
    getGrossRevenueBdt(scope),
    getCompletedRefundBdt(scope),
  ]);
  return { grossRevenueBdt, netRevenueBdt: grossRevenueBdt - refundedBdt };
}
