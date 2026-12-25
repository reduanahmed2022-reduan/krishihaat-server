import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import {
  callbackErrorRedirect,
  handlePaymentCancel,
  handlePaymentFail,
  handlePaymentIpn,
  handlePaymentSuccess,
  listMyPayments,
} from './payment.service';

function payloadFromReq(req: { body?: unknown; query?: unknown }): unknown {
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const query = req.query && typeof req.query === 'object' ? (req.query as Record<string, unknown>) : {};
  // Query fills missing fields (GET callbacks); body takes precedence (POST callbacks/IPN).
  return { ...query, ...body };
}

// Browser callbacks always end in a redirect, even for handled failures.
function redirectCallbackError(
  res: { headersSent: boolean; redirect: (status: number, url: string) => void },
  payload: unknown,
  error: unknown,
): void {
  const statusCode =
    typeof error === 'object' && error !== null && typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : 500;
  console.error('[payment] browser callback error:', {
    errorName: error instanceof Error ? error.name : 'UnknownError',
    statusCode,
  });
  if (res.headersSent) return;
  res.redirect(302, callbackErrorRedirect(payload));
}

export const paymentSuccess: RequestHandler = (req, res) => {
  const payload = payloadFromReq(req);
  void handlePaymentSuccess(payload)
    .then((result) => res.redirect(302, result.redirectUrl))
    .catch((error: unknown) => redirectCallbackError(res, payload, error));
};

export const paymentFail: RequestHandler = (req, res) => {
  const payload = payloadFromReq(req);
  void handlePaymentFail(payload)
    .then((result) => res.redirect(302, result.redirectUrl))
    .catch((error: unknown) => redirectCallbackError(res, payload, error));
};

export const paymentCancel: RequestHandler = (req, res) => {
  const payload = payloadFromReq(req);
  void handlePaymentCancel(payload)
    .then((result) => res.redirect(302, result.redirectUrl))
    .catch((error: unknown) => redirectCallbackError(res, payload, error));
};

// IPN response contract (KrishiHaat guarantees; provider behavior is NOT documented):
// - 200 {success:true}  : processed, already finalized, or reconciled.
// - 200 {success:false} : permanently malformed payload or unknown order; nothing mutated.
// - 502/503/504        : transient validation failure; safe to retry.
// - 500                : unexpected error; generic body only.
// SSLCommerz does not document how it interprets these status codes, so HTTP 200 here is
// NOT a claim that the provider treats the IPN as acknowledged.
export const paymentIpn: RequestHandler = (req, res) => {
  void (async () => {
    const result = await handlePaymentIpn(payloadFromReq(req));
    if (!result.ok) {
      console.warn('[payment] IPN not processed.', { reason: result.message });
    }
    res.status(200).json({ success: result.ok, message: result.message });
  })().catch((error: unknown) => {
    const retryable =
      typeof error === 'object' &&
      error !== null &&
      (error as { retryable?: unknown }).retryable === true;
    const statusCode =
      typeof error === 'object' && error !== null && typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? ((error as { statusCode: number }).statusCode)
        : 500;

    if (retryable) {
      // Indeterminate validation failure: signal a retryable response.
      const status = statusCode >= 400 && statusCode <= 599 ? statusCode : 503;
      console.warn('[payment] IPN transient failure.', { statusCode: status });
      res.status(status).json({
        success: false,
        message: 'Temporary validation failure. Please retry IPN.',
      });
      return;
    }

    // Do not expose internals (messages, stack, credentials) to the caller or logs.
    console.error('[payment] IPN unexpected failure.', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    res.status(500).json({ success: false, message: 'IPN processing failed.' });
  });
};

export const getMyPayments: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const payments = await listMyPayments(req.authUser);
    res.status(200).json({ success: true, data: payments });
  })().catch(next);
};

