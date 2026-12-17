import type { RequestHandler } from 'express';

import { ROLES } from '../config/constants';
import { ApiError } from '../utils/ApiError';

export const verifyOperator: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    next(ApiError.unauthorized('Authentication is required.'));
    return;
  }

  if (req.authUser.role !== ROLES.operator) {
    next(ApiError.forbidden('Only operators can access this resource.'));
    return;
  }

  next();
};
