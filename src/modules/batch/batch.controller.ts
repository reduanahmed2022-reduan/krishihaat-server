import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { getPublicBatch, listPublicBatches } from './batch.service';
import { batchListQuerySchema } from './batch.validation';

export const getBatches: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = batchListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid batch query.');
    }

    const result = await listPublicBatches(parsed.data);
    res.status(200).json({ success: true, ...result });
  })().catch(next);
};

export const getBatchById: RequestHandler = (req, res, next) => {
  void (async () => {
    const batch = await getPublicBatch(req.params.id);
    res.status(200).json({ success: true, data: batch });
  })().catch(next);
};
