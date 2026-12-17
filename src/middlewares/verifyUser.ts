import type { RequestHandler } from 'express';

import { ROLES } from '../config/constants';
import { ApiError } from '../utils/ApiError';

export const verifyUser: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    next(ApiError.unauthorized('Authentication is required.'));
    return;
  }

  if (req.authUser.role !== ROLES.user) {
    next(ApiError.forbidden('Only users can access this resource.'));
    return;
  }

  next();
};
