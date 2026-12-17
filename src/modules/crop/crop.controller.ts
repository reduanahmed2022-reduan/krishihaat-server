import type { RequestHandler } from 'express';

import { ApiError } from '../../utils/ApiError';
import { createCrop, deleteCrop, listCrops, updateCrop } from './crop.service';
import { createCropSchema, cropListQuerySchema, updateCropSchema } from './crop.validation';

export const getCrops: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = cropListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid crop query.');
    }

    const crops = await listCrops(parsed.data.active === 'true');
    res.status(200).json({ success: true, data: crops });
  })().catch(next);
};

export const postCrop: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = createCropSchema.safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid crop data.');
    }

    const crop = await createCrop(parsed.data);
    res.status(201).json({ success: true, data: crop });
  })().catch(next);
};

export const patchCrop: RequestHandler = (req, res, next) => {
  void (async () => {
    const parsed = updateCropSchema.safeParse(req.body);
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid crop data.');
    }

    const crop = await updateCrop(req.params.id, parsed.data);
    res.status(200).json({ success: true, data: crop });
  })().catch(next);
};

export const removeCrop: RequestHandler = (req, res, next) => {
  void (async () => {
    const result = await deleteCrop(req.params.id);
    res.status(200).json({ success: true, data: result });
  })().catch(next);
};
