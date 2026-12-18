import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyAdmin } from '../../middlewares/verifyAdmin';
import { getBatches, getPayments, getStats, getUsers, patchVerifyUser } from './admin.controller';

export function createAdminRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/stats', verifyToken, verifyAdmin, getStats);
  router.get('/users', verifyToken, verifyAdmin, getUsers);
  router.patch('/users/:id/verify', verifyToken, verifyAdmin, patchVerifyUser);
  router.get('/batches', verifyToken, verifyAdmin, getBatches);
  router.get('/payments', verifyToken, verifyAdmin, getPayments);

  return router;
}
