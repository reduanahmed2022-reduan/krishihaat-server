import { Router } from 'express';
import type { RequestHandler } from 'express';

import { createRateLimit } from '../../middlewares/rateLimit';
import { verifyUser } from '../../middlewares/verifyUser';
import { postHarvestAssistant } from './ai.controller';

const harvestAssistantRateLimit = createRateLimit({
  windowMs: 5 * 60 * 1000,
  max: 10,
  keyPrefix: 'ai-harvest-assistant',
  message: 'You are asking too quickly. Please wait a moment and try again.',
});

export function createAiRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.post('/harvest-assistant', verifyToken, verifyUser, harvestAssistantRateLimit, postHarvestAssistant);

  return router;
}
