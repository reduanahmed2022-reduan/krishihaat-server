import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyUser } from '../../middlewares/verifyUser';
import { getMyPayments, paymentCancel, paymentFail, paymentSuccess } from './payment.controller';

export function createPaymentRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.post('/success', paymentSuccess);
  router.post('/fail', paymentFail);
  router.post('/cancel', paymentCancel);
  router.get('/my', verifyToken, verifyUser, getMyPayments);

  return router;
}
