import { Router } from 'express';

import { getBatchById, getBatches } from './batch.controller';

export function createBatchRouter(): Router {
  const router = Router();

  router.get('/', getBatches);
  router.get('/:id', getBatchById);

  return router;
}
