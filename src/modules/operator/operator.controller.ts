import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { getOperatorPayments, getOperatorStats } from './operator.service';
import { OrderModel } from '../order/order.model';

export interface OrderSummary {
  id: string;
  tranId: string;
  batchTitle: string;
  cropName: string;
  image: string;
  farmName: string;
  buyerName: string;
  buyerEmail: string;
  quantityKg: number;
  pricePerKg: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
}

export interface OrderDetails {
  id: string;
  tranId: string;
  batchTitle: string;
  cropName: string;
  image: string;
  harvestDate: string;
  farmName: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryDistrict: string;
  quantityKg: number;
  pricePerKg: number;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
}

type OperatorOrderSummaryRecord = Omit<OrderSummary, 'id'> & { _id: unknown };
type OperatorOrderDetailsRecord = Omit<OrderDetails, 'id'> & { _id: unknown };

export const getStats: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const stats = await getOperatorStats(req.authUser);
    res.status(200).json({ success: true, data: stats });
  })().catch(next);
};

export const getOperatorOrders: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const authUser = req.authUser as { email: string };
    const operatorEmail = authUser.email.toLowerCase();

    // Type-safe query parameter extraction
    const query = req.query as {
      status?: string;
      search?: string;
      paymentStatus?: string;
    };

    const filter: Record<string, unknown> = { operatorEmail };

    if (query.status) {
      filter.status = query.status;
    }

    if (query.paymentStatus) {
      filter.paymentStatus = query.paymentStatus;
    }

    if (query.search) {
      filter.$or = [
        { tranId: { $regex: query.search, $options: 'i' } },
        { batchTitle: { $regex: query.search, $options: 'i' } },
        { buyerName: { $regex: query.search, $options: 'i' } },
      ];
    }

    const orders = await OrderModel.find(filter)
      .sort({ createdAt: -1 })
      .lean<OperatorOrderSummaryRecord[]>();

    res.status(200).json({
      success: true,
      data: orders.map((order) => ({ ...order, id: String(order._id) })),
    });
  })().catch(next);
};

export const getOperatorOrderDetails: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const authUser = req.authUser as { email: string };
    const operatorEmail = authUser.email.toLowerCase();
    const rawTranId = req.query.tranId;

    if (typeof rawTranId !== 'string' || rawTranId.trim().length === 0) {
      throw ApiError.badRequest('Transaction ID is required.');
    }

    const tranId = rawTranId.trim();
    if (tranId.length > 100) {
      throw ApiError.badRequest('Invalid transaction ID.');
    }

    // Ownership is enforced by the operatorEmail scope, never by tranId alone.
    const order = await OrderModel.findOne({
      tranId,
      operatorEmail,
    })
      .lean<OperatorOrderDetailsRecord | null>();

    if (!order) {
      throw ApiError.notFound('Order not found or access denied.');
    }

    res.status(200).json({
      success: true,
      data: { ...order, id: String(order._id) },
    });
  })().catch(next);
};

export const getPayments: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const data = await getOperatorPayments(req.authUser);
    res.status(200).json({ success: true, data });
  })().catch(next);
};
