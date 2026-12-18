import type { RequestHandler } from 'express';
import { z } from 'zod';

import { BATCH_STATUSES, PAYMENT_RECORD_STATUSES, ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { getAdminStats, listAdminBatches, listAdminPayments, listAdminUsers, setOperatorVerification } from './admin.service';

const usersQuerySchema = z.object({
  role: z.enum([ROLES.user, ROLES.operator, ROLES.admin]).optional(),
}).strict();

const verifySchema = z.object({
  isVerified: z.boolean(),
}).strict();

const batchesQuerySchema = z.object({
  status: z.enum([BATCH_STATUSES.open, BATCH_STATUSES.dispatched, BATCH_STATUSES.delivered, BATCH_STATUSES.cancelled]).optional(),
}).strict();

const paymentsQuerySchema = z.object({
  status: z.enum([PAYMENT_RECORD_STATUSES.valid, PAYMENT_RECORD_STATUSES.failed, PAYMENT_RECORD_STATUSES.cancelled]).optional(),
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

export const getBatches: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = batchesQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid query.');
    const batches = await listAdminBatches(parsed.data.status);
    res.status(200).json({ success: true, data: batches });
  })().catch(next);
};

export const getPayments: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = paymentsQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid query.');
    const result = await listAdminPayments(parsed.data.status);
    res.status(200).json({ success: true, data: result.data, totalValidRevenue: result.totalValidRevenue });
  })().catch(next);
};

export const getStats: RequestHandler = (_req, res, next) => {
  void (async () => {
    const stats = await getAdminStats();
    res.status(200).json({ success: true, data: stats });
  })().catch(next);
};
