import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { handlePaymentCancel, handlePaymentFail, handlePaymentSuccess, listMyPayments } from './payment.service';

function readPayload(req: Parameters<RequestHandler>[0]): Record<string, unknown> {
  const body: unknown = req.body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export const paymentSuccess: RequestHandler = (req, res, next) => {
  void (async () => {
    const result = await handlePaymentSuccess(readPayload(req));
    res.redirect(302, result.redirectUrl);
  })().catch(next);
};

export const paymentFail: RequestHandler = (req, res, next) => {
  void (async () => {
    const result = await handlePaymentFail(readPayload(req));
    res.redirect(302, result.redirectUrl);
  })().catch(next);
};

export const paymentCancel: RequestHandler = (req, res, next) => {
  void (async () => {
    const result = await handlePaymentCancel(readPayload(req));
    res.redirect(302, result.redirectUrl);
  })().catch(next);
};

export const getMyPayments: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const payments = await listMyPayments(req.authUser.email);
    res.status(200).json({ success: true, data: payments });
  })().catch(next);
};

