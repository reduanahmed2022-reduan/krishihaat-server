import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyOperator, verifyVerifiedOperator } from '../../middlewares/verifyOperator';
import { getPayments, getStats } from './operator.controller';
import { getOperatorOrders, getOperatorOrderDetails } from './operator.controller';

export function createOperatorRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/stats', verifyToken, verifyOperator, verifyVerifiedOperator, getStats);
  router.get('/orders', verifyToken, verifyOperator, verifyVerifiedOperator, getOperatorOrders);
  router.get('/orders/details', verifyToken, verifyOperator, verifyVerifiedOperator, getOperatorOrderDetails);
  router.get('/payments', verifyToken, verifyOperator, verifyVerifiedOperator, getPayments);

  return router;
}
