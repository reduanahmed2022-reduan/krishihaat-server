import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyUser } from '../../middlewares/verifyUser';
import { getMyOrder, getMyOrderStatsHandler, getMyOrders, postOrder } from './order.controller';

export function createOrderRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.post('/', verifyToken, verifyUser, postOrder);
  router.get('/my', verifyToken, verifyUser, getMyOrders);
  router.get('/my/stats', verifyToken, verifyUser, getMyOrderStatsHandler);
  router.get('/my/:tranId', verifyToken, verifyUser, getMyOrder);

  return router;
}
