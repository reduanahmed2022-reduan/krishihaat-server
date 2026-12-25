import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyAdmin } from '../../middlewares/verifyAdmin';
import { getBatches, getOrders, getPaymentReviews, getPayments, getStats, getUsers, patchUser, patchVerifyUser, postRefundCompletion } from './admin.controller';

export function createAdminRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/stats', verifyToken, verifyAdmin, getStats);
  router.get('/users', verifyToken, verifyAdmin, getUsers);
  router.patch('/users/:id', verifyToken, verifyAdmin, patchUser);
  router.patch('/users/:id/verify', verifyToken, verifyAdmin, patchVerifyUser);
  router.get('/batches', verifyToken, verifyAdmin, getBatches);
  router.get('/orders', verifyToken, verifyAdmin, getOrders);
  router.get('/payments', verifyToken, verifyAdmin, getPayments);
  router.get('/payment-reviews', verifyToken, verifyAdmin, getPaymentReviews);
  router.post('/orders/:id/refund', verifyToken, verifyAdmin, postRefundCompletion);

  return router;
}
