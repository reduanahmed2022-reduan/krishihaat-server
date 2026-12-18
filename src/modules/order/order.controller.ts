import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { createOrder, getMyOrderByTranId, getMyOrderStats, listMyOrders } from './order.service';
import { initPaymentForOrder } from '../payment/payment.service';

export const postOrder: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const order = await createOrder(req.authUser, req.body);

    try {
      const payment = await initPaymentForOrder(order);
      res.status(201).json({
        success: true,
        data: {
          order,
          gatewayUrl: payment.gatewayUrl,
          tranId: payment.tranId,
        },
      });
    } catch (error: unknown) {
      // Keep the order as pending/unpaid? Spec says "mark or report the failure clearly..."
      // Mark as failed so it doesn't look confirmed; user can try again.
      const { OrderModel } = await import('./order.model');
      const { ORDER_STATUSES, PAYMENT_STATUSES } = await import('../../config/constants');
      await OrderModel.updateOne(
        { tranId: order.tranId, paymentStatus: PAYMENT_STATUSES.unpaid },
        { $set: { status: ORDER_STATUSES.failed, paymentStatus: PAYMENT_STATUSES.unpaid } },
      );

      if (error instanceof ApiError) {
        throw error;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not start the payment session. Please try again.';
      throw new ApiError(502, message);
    }
  })().catch(next);
};

export const getMyOrders: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const orders = await listMyOrders(req.authUser, req.query);
    res.status(200).json({ success: true, data: orders });
  })().catch(next);
};

export const getMyOrderStatsHandler: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const stats = await getMyOrderStats(req.authUser);
    res.status(200).json({ success: true, data: stats });
  })().catch(next);
};

export const getMyOrder: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const order = await getMyOrderByTranId(req.authUser, req.params.tranId ?? '');
    res.status(200).json({ success: true, data: order });
  })().catch(next);
};
