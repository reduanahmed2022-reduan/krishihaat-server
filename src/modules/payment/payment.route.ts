import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyUser } from '../../middlewares/verifyUser';
import { getMyPayments, paymentCancel, paymentFail, paymentSuccess } from './payment.controller';

export function createPaymentRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/success', paymentSuccess);
  router.post('/success', paymentSuccess);
  router.get('/fail', paymentFail);
  router.post('/fail', paymentFail);
  router.get('/cancel', paymentCancel);
  router.post('/cancel', paymentCancel);
  router.get('/my', verifyToken, verifyUser, getMyPayments);

  return router;
}
