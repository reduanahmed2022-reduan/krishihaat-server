import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { askHarvestAssistant } from './ai.service';
import { harvestAssistantSchema } from './ai.validation';

export const postHarvestAssistant: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const parsed = harvestAssistantSchema.safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid message.');
    }

    const result = await askHarvestAssistant(parsed.data.message);
    res.status(200).json({ success: true, data: result });
  })().catch(next);
};
