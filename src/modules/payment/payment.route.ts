import { Router, urlencoded } from 'express';
import type { RequestHandler } from 'express';

import { createRateLimit } from '../../middlewares/rateLimit';
import { verifyUser } from '../../middlewares/verifyUser';
import { getMyPayments, paymentCancel, paymentFail, paymentIpn, paymentSuccess } from './payment.controller';

export function createPaymentRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  const paymentCallbackRateLimit = createRateLimit({
    windowMs: 5 * 60 * 1000,
    max: 60,
    keyPrefix: 'payment-callback',
    message: 'Too many payment callback requests. Please wait and try again.',
  });

  // Separate generous limit for provider IPN retries; 429 is non-2xx but legitimate
  // SSLCommerz retry bursts should stay well below this threshold.
  const paymentIpnRateLimit = createRateLimit({
    windowMs: 5 * 60 * 1000,
    max: 120,
    keyPrefix: 'payment-ipn',
    message: 'Too many payment IPN requests. Please retry later.',
  });

  // SSLCommerz callbacks/IPN send application/x-www-form-urlencoded payloads.
  router.use(urlencoded({ extended: false }));

  router.get('/success', paymentCallbackRateLimit, paymentSuccess);
  router.post('/success', paymentCallbackRateLimit, paymentSuccess);
  router.get('/fail', paymentCallbackRateLimit, paymentFail);
  router.post('/fail', paymentCallbackRateLimit, paymentFail);
  router.get('/cancel', paymentCallbackRateLimit, paymentCancel);
  router.post('/cancel', paymentCallbackRateLimit, paymentCancel);
  router.post('/ipn', paymentIpnRateLimit, paymentIpn);
  router.get('/my', verifyToken, verifyUser, getMyPayments);

  return router;
}
