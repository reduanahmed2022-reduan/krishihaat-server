import type { RequestHandler } from 'express';
import { z } from 'zod';

import { BATCH_STATUSES, PAYMENT_RECORD_STATUSES, ROLES } from '../../config/constants';
import { ApiError } from '../../utils/ApiError';
import { completeManualRefund } from '../payment/payment.service';
import { getAdminStats, listAdminBatches, listAdminOrders, listAdminPayments, listAdminUsers, listPaymentReviews, setOperatorVerification, updateAdminUser } from './admin.service';

const usersQuerySchema = z.object({
  role: z.enum([ROLES.user, ROLES.operator, ROLES.admin]).optional(),
}).strict();

const verifySchema = z.object({
  isVerified: z.boolean(),
}).strict();

const updateUserSchema = z.object({
  role: z.enum([ROLES.user, ROLES.operator, ROLES.admin]).optional(),
  isBlocked: z.boolean().optional(),
}).strict().refine((v) => v.role !== undefined || v.isBlocked !== undefined, { message: 'Provide role or isBlocked.' });

const batchesQuerySchema = z.object({
  status: z.enum([BATCH_STATUSES.open, BATCH_STATUSES.dispatched, BATCH_STATUSES.delivered, BATCH_STATUSES.cancelled]).optional(),
}).strict();

const paymentsQuerySchema = z.object({
  status: z.enum([PAYMENT_RECORD_STATUSES.valid, PAYMENT_RECORD_STATUSES.failed, PAYMENT_RECORD_STATUSES.cancelled]).optional(),
}).strict();

const refundCompletionSchema = z.object({
  amount: z.number().finite().positive('Refund amount must be positive.'),
  reference: z.string().trim().min(3, 'A refund reference is required.').max(120, 'Refund reference is too long.'),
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

export const patchUser: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) throw ApiError.unauthorized('Authentication is required.');
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid user update payload.');
    const user = await updateAdminUser(req.params.id ?? '', parsed.data, req.authUser.id);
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

export const getOrders: RequestHandler = (_req, res, next) => {
  void (async () => {
    const orders = await listAdminOrders();
    res.status(200).json({ success: true, data: orders });
  })().catch(next);
};

export const getPayments: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = paymentsQuerySchema.safeParse(req.query);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid query.');
    const result = await listAdminPayments(parsed.data.status);
    res.status(200).json({
      success: true,
      data: result.data,
      totalValidRevenue: result.totalValidRevenue,
      netRevenueBdt: result.netRevenueBdt,
    });
  })().catch(next);
};

export const postRefundCompletion: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) throw ApiError.unauthorized('Authentication is required.');
    const parsed = refundCompletionSchema.safeParse(req.body);
    if (!parsed.success) throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid refund payload.');
    const result = await completeManualRefund({
      orderId: req.params.id ?? '',
      amount: parsed.data.amount,
      reference: parsed.data.reference,
      actorId: req.authUser.id,
    });
    res.status(200).json({ success: true, data: result });
  })().catch(next);
};

export const getPaymentReviews: RequestHandler = (_req, res, next) => {
  void (async () => {
    const reviews = await listPaymentReviews();
    res.status(200).json({ success: true, data: reviews });
  })().catch(next);
};

export const getStats: RequestHandler = (_req, res, next) => {
  void (async () => {
    const stats = await getAdminStats();
    res.status(200).json({ success: true, data: stats });
  })().catch(next);
};
