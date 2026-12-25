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

// Gate for buyer-sensitive operator data (orders, buyer details, revenue, stats).
// Ownership still has to be checked by the handler/service afterwards.
export const verifyVerifiedOperator: RequestHandler = (req, _res, next) => {
  if (!req.authUser) {
    next(ApiError.unauthorized('Authentication is required.'));
    return;
  }

  if (req.authUser.role !== ROLES.operator) {
    next(ApiError.forbidden('Only operators can access this resource.'));
    return;
  }

  if (req.authUser.isVerified !== true) {
    next(ApiError.forbidden('Your operator account must be verified by an admin before you can access buyer or revenue data.'));
    return;
  }

  next();
};
