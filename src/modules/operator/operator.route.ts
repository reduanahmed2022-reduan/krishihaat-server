import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyOperator } from '../../middlewares/verifyOperator';
import { getStats } from './operator.controller';

export function createOperatorRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/stats', verifyToken, verifyOperator, getStats);

  return router;
}
