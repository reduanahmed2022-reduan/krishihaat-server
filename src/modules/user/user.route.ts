import { Router } from 'express';

import type { RequestHandler } from 'express';

import { getMe, patchMe } from './user.controller';

export function createUserRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/me', verifyToken, getMe);
  router.patch('/me', verifyToken, patchMe);

  return router;
}
