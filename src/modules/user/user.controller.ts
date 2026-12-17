import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { getCurrentUserProfile, updateCurrentUserProfile } from './user.service';
import { updateProfileSchema } from './user.validation';

export const getMe: RequestHandler = async (req, res, next) => {
  try {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const user = await getCurrentUserProfile(req.authUser.id);
    res.status(200).json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

export const patchMe: RequestHandler = async (req, res, next) => {
  try {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid profile data.';
      throw ApiError.badRequest(message);
    }

    const user = await updateCurrentUserProfile(req.authUser, parsed.data);
    res.status(200).json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};
