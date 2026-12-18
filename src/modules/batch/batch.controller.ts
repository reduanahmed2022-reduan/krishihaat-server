import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import {
  changeOperatorBatchStatus,
  createOperatorBatch,
  deleteOperatorBatch,
  getOperatorBatchOrders,
  getPublicBatch,
  listMyBatches,
  listPublicBatches,
  updateOperatorBatch,
} from './batch.service';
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

export const postBatch: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const batch = await createOperatorBatch(req.authUser, req.body);
    res.status(201).json({ success: true, data: batch });
  })().catch(next);
};

export const getMyBatches: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const batches = await listMyBatches(req.authUser);
    res.status(200).json({ success: true, data: batches });
  })().catch(next);
};

export const patchBatch: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const batch = await updateOperatorBatch(req.authUser, req.params.id ?? '', req.body);
    res.status(200).json({ success: true, data: batch });
  })().catch(next);
};

export const deleteBatch: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const result = await deleteOperatorBatch(req.authUser, req.params.id ?? '');
    res.status(200).json({ success: true, data: result });
  })().catch(next);
};

export const patchBatchStatus: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const batch = await changeOperatorBatchStatus(req.authUser, req.params.id ?? '', req.body);
    res.status(200).json({ success: true, data: batch });
  })().catch(next);
};

export const getBatchOrders: RequestHandler = (req, res, next) => {
  void (async () => {
    if (!req.authUser) {
      throw ApiError.unauthorized('Authentication is required.');
    }
    const result = await getOperatorBatchOrders(req.authUser, req.params.id ?? '');
    res.status(200).json({ success: true, data: result });
  })().catch(next);
};
