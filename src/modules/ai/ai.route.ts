import { Router } from 'express';
import type { RequestHandler } from 'express';

import { verifyUser } from '../../middlewares/verifyUser';
import { postHarvestAssistant } from './ai.controller';

export function createAiRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.post('/harvest-assistant', verifyToken, verifyUser, postHarvestAssistant);

  return router;
}
