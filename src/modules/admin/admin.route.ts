import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyAdmin } from '../../middlewares/verifyAdmin';
import { getUsers, patchVerifyUser } from './admin.controller';

export function createAdminRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/users', verifyToken, verifyAdmin, getUsers);
  router.patch('/users/:id/verify', verifyToken, verifyAdmin, patchVerifyUser);

  return router;
}
