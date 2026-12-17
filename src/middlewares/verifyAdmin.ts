import type { RequestHandler } from 'express';

import { ROLES } from '../config/constants';
import { ApiError } from '../utils/ApiError';

export const verifyAdmin: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    next(ApiError.unauthorized('Authentication is required.'));
    return;
  }

  if (req.authUser.role !== ROLES.admin) {
    next(ApiError.forbidden('Only admins can access this resource.'));
    return;
  }

  next();
};
