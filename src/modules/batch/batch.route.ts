import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyOperator, verifyVerifiedOperator } from '../../middlewares/verifyOperator';
import { deleteBatch, getBatchById, getBatchOrders, getBatches, getMyBatches, patchBatch, patchBatchStatus, postBatch } from './batch.controller';

export function createBatchRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/', getBatches);
  router.get('/my', verifyToken, verifyOperator, getMyBatches);
  router.get('/:id/orders', verifyToken, verifyOperator, verifyVerifiedOperator, getBatchOrders);
  router.get('/:id', getBatchById);
  router.post('/', verifyToken, verifyOperator, postBatch);
  router.patch('/:id/status', verifyToken, verifyOperator, patchBatchStatus);
  router.patch('/:id', verifyToken, verifyOperator, patchBatch);
  router.delete('/:id', verifyToken, verifyOperator, deleteBatch);

  return router;
}
