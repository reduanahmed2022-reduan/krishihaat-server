import type { RequestHandler } from 'express';
import { z } from 'zod';

import { ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { listAdminUsers, setOperatorVerification } from './admin.service';

const usersQuerySchema = z.object({
  role: z.enum([ROLES.user, ROLES.operator, ROLES.admin]).optional(),
}).strict();

const verifySchema = z.object({
  isVerified: z.boolean(),
}).strict();

export const getUsers: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = usersQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid query.');
    const users = await listAdminUsers(parsed.data.role);
    res.status(200).json({ success: true, data: users });
  })().catch(next);
};

export const patchVerifyUser: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) throw ApiError.unauthorized('Authentication is required.');
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid verification payload.');
    const user = await setOperatorVerification(req.params.id ?? '', parsed.data.isVerified, req.authUser.id);
    res.status(200).json({ success: true, data: user });
  })().catch(next);
};
