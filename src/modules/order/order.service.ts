import crypto from 'crypto';

import { BATCH_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES } from '../../config/constants';
import type { AuthUser } from '../../types/auth';
import { ApiError } from '../../utils/ApiError';
import { parseObjectId } from '../../utils/objectId';
import { BatchModel, type BatchDocument } from '../batch/batch.model';
import { ACTIVE_SALE_PAYMENT_STATUSES, SOLD_ORDER_STATUSES } from '../payment/payment.metrics';
import { OrderModel, type OrderDocument } from './order.model';
import { createOrderSchema, orderStatusQuerySchema, type CreateOrderInput } from './order.validation';

export interface OrderResponse {
  id: string;
  batchId: string;
  batchTitle: string;
  cropName: string;
  image: string;
  harvestDate: string;
  operatorEmail: string;
  farmName: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryDistrict: string;
  quantityKg: number;
  pricePerKg: number;
  deliveryCharge: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  tranId: string;
  createdAt: string | null;
}

export interface BuyerOrderStats {
  totalOrders: number;
  activeOrders: number;
  totalKgPurchased: number;
  totalSpentBdt: number;
}

interface OrderRecord {
  _id: unknown;
  batchId: unknown;
  batchTitle: string;
  cropName: string;
  image: string;
  harvestDate: Date;
  operatorEmail: string;
  farmName: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryDistrict: string;
  quantityKg: number;
  pricePerKg: number;
  deliveryCharge: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  tranId: string;
  createdAt?: Date;
}

function toResponse(order: OrderRecord): OrderResponse {
  return {
    id: String(order._id),
    batchId: String(order.batchId),
    batchTitle: order.batchTitle,
    cropName: order.cropName,
    image: order.image,
    harvestDate: new Date(order.harvestDate).toISOString(),
    operatorEmail: order.operatorEmail,
    farmName: order.farmName,
    buyerName: order.buyerName,
    buyerEmail: order.buyerEmail,
    buyerPhone: order.buyerPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryDistrict: order.deliveryDistrict,
    quantityKg: order.quantityKg,
    pricePerKg: order.pricePerKg,
    deliveryCharge: order.deliveryCharge,
    totalAmount: order.totalAmount,
    status: order.status,
    paymentStatus: order.paymentStatus,
    tranId: order.tranId,
    createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
  };
}

function parseCreateInput(input: unknown): CreateOrderInput {
  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid order data.');
  }
  return parsed.data;
}

function generateTranId(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `KH${stamp}${rand}`;
}

function assertBatchOrderable(batch: BatchDocument, quantityKg: number): void {
  if (batch.status !== BATCH_STATUSES.open) {
    throw ApiError.conflict('This batch is not open for pre-orders.');
  }
  if (batch.harvestDate.getTime() <= Date.now()) {
    throw ApiError.conflict('The harvest date has passed, so pre-orders are closed.');
  }
  if (batch.availableKg <= 0) {
    throw ApiError.conflict('This batch is sold out.');
  }
  if (quantityKg < batch.minOrderKg) {
    throw ApiError.badRequest(`Minimum order is ${batch.minOrderKg} kg for this batch.`);
  }
  if (quantityKg > batch.availableKg) {
    throw ApiError.badRequest(`Only ${batch.availableKg} kg is available for this batch.`);
  }
}

export async function createOrder(
  authUser: AuthUser,
  input: unknown,
): Promise<OrderResponse> {
  const parsed = parseCreateInput(input);
  const batchId = parseObjectId(parsed.batchId, 'batch ID');
  const batch = await BatchModel.findById<BatchDocument | null>(batchId);

  if (!batch) {
    throw ApiError.notFound('Batch not found.');
  }

  assertBatchOrderable(batch, parsed.quantityKg);

  const totalAmount = parsed.quantityKg * batch.pricePerKg + batch.deliveryCharge;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const tranId = generateTranId();
    try {
      const created = (await OrderModel.create({
        batchId: batch._id,
        batchTitle: batch.title,
        cropName: batch.cropName,
        image: batch.image,
        harvestDate: batch.harvestDate,
        operatorEmail: batch.operatorEmail,
        farmName: batch.farmName,
        buyerName: authUser.name,
        buyerEmail: authUser.email.toLowerCase(),
        buyerPhone: parsed.phone.trim(),
        deliveryAddress: parsed.deliveryAddress.trim(),
        deliveryDistrict: parsed.deliveryDistrict,
        quantityKg: parsed.quantityKg,
        pricePerKg: batch.pricePerKg,
        deliveryCharge: batch.deliveryCharge,
        totalAmount,
        status: ORDER_STATUSES.pending,
        paymentStatus: PAYMENT_STATUSES.unpaid,
        tranId,
      })) as OrderDocument;

      return toResponse(created.toObject());
    } catch (error: unknown) {
      lastError = error;
      const code = (error as { code?: unknown })?.code;
      if (code === 11000 && attempt === 0) {
        continue;
      }
      throw error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to create order.');
}

export async function listMyOrders(
  authUser: AuthUser,
  rawQuery: unknown,
): Promise<OrderResponse[]> {
  const parsed = orderStatusQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid order query.');
  }

  const filter: Record<string, unknown> = { buyerEmail: authUser.email.toLowerCase() };
  if (parsed.data.status) {
    filter.status = parsed.data.status;
  }

  const orders = await OrderModel.find(filter).sort({ createdAt: -1, _id: -1 }).lean<OrderRecord[]>();
  return orders.map((order) => toResponse(order));
}

export async function getMyOrderStats(authUser: AuthUser): Promise<BuyerOrderStats> {
  const buyerEmail = authUser.email.toLowerCase();
  const paidCountedStatuses = [...SOLD_ORDER_STATUSES];
  const activeStatuses = [ORDER_STATUSES.confirmed, ORDER_STATUSES.dispatched];
  const capturedStatuses = [...ACTIVE_SALE_PAYMENT_STATUSES];

  const result = await OrderModel.aggregate<{
    totalOrders: number;
    activeOrders: number;
    totalKgPurchased: number;
    totalSpentBdt: number;
  }>([
    { $match: { buyerEmail } },
    {
      $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        activeOrders: {
          $sum: {
            $cond: [{ $in: ['$status', activeStatuses] }, 1, 0],
          },
        },
        totalKgPurchased: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ['$paymentStatus', capturedStatuses] },
                  { $in: ['$status', paidCountedStatuses] },
                ],
              },
              '$quantityKg',
              0,
            ],
          },
        },
        totalSpentBdt: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $in: ['$paymentStatus', capturedStatuses] },
                  { $in: ['$status', paidCountedStatuses] },
                ],
              },
              '$totalAmount',
              0,
            ],
          },
        },
      },
    },
  ]);

  const stats = result[0];
  return {
    totalOrders: stats?.totalOrders ?? 0,
    activeOrders: stats?.activeOrders ?? 0,
    totalKgPurchased: stats?.totalKgPurchased ?? 0,
    totalSpentBdt: stats?.totalSpentBdt ?? 0,
  };
}

export async function getMyOrderByTranId(
  authUser: AuthUser,
  tranId: string,
): Promise<OrderResponse> {
  const safeTranId = tranId.trim();
  if (!safeTranId) {
    throw ApiError.badRequest('Transaction ID is required.');
  }

  const order = await OrderModel.findOne({
    tranId: safeTranId,
    buyerEmail: authUser.email.toLowerCase(),
  }).lean<OrderRecord | null>();

  if (!order) {
    throw ApiError.notFound('Order not found.');
  }

  return toResponse(order);
}

export async function getOrderByTranId(tranId: string): Promise<OrderDocument | null> {
  const safeTranId = tranId.trim();
  if (!safeTranId) return null;
  return OrderModel.findOne({ tranId: safeTranId });
}
