import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { getOperatorStats } from './operator.service';

export const getStats: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const stats = await getOperatorStats(req.authUser);
    res.status(200).json({ success: true, data: stats });
  })().catch(next);
};
