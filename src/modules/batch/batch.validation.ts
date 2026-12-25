import { z } from 'zod';

import { BATCH_SORT_OPTIONS, CROP_CATEGORIES, DEFAULT_PAGE_SIZE, DISPLAY_GROUPS } from '../../config/constants';
import { DISTRICTS } from '../../utils/districts';

export const MAX_BATCH_PAGE_SIZE = 50;

export const batchListQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    category: z.enum(CROP_CATEGORIES).optional(),
    district: z.enum(DISTRICTS).optional(),
    sort: z
      .enum([
        BATCH_SORT_OPTIONS.priceAsc,
        BATCH_SORT_OPTIONS.priceDesc,
        BATCH_SORT_OPTIONS.harvestAsc,
        BATCH_SORT_OPTIONS.newest,
      ])
      .default(BATCH_SORT_OPTIONS.newest),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_BATCH_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
    available: z.enum(['true', 'false']).optional(),
    group: z.enum([DISPLAY_GROUPS.homepage, DISPLAY_GROUPS.harvest]).optional(),
  })
  .strict();

export type BatchListQuery = z.infer<typeof batchListQuerySchema>;

const objectIdString = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid crop ID.');

const positiveNumber = z.number().finite().positive();

const batchFields = z
  .object({
    cropId: objectIdString,
    title: z.string().trim().min(1, 'Batch title is required').max(200),
    description: z.string().trim().min(1, 'Batch description is required').max(2000),
    image: z.string().trim().url('Image must be a valid URL').max(500),
    district: z.enum(DISTRICTS),
    harvestDate: z.coerce.date().refine(
      (value) => value.getTime() > Date.now(),
      'Harvest date must be in the future',
    ),
    totalKg: positiveNumber,
    pricePerKg: positiveNumber,
    minOrderKg: z.number().finite().int().positive(),
    deliveryCharge: z.number().finite().min(0, 'Delivery charge cannot be negative'),
    // Copied fields are accepted only so the service can replace them from server data.
    cropName: z.string().optional(),
    category: z.string().optional(),
    availableKg: z.number().optional(),
    status: z.string().optional(),
    operatorName: z.string().optional(),
    operatorEmail: z.string().optional(),
    farmName: z.string().optional(),
    // Display grouping for frontend sections (homepage vs harvest listing).
    displayGroup: z.enum([DISPLAY_GROUPS.homepage, DISPLAY_GROUPS.harvest]).optional(),
  })
  .strict();

export const createBatchSchema = batchFields.refine((value) => value.minOrderKg <= value.totalKg, {
  message: 'Minimum order kg cannot be greater than total kg.',
  path: ['minOrderKg'],
});

export const updateBatchSchema = batchFields.partial().strict().refine(
  (value) => Object.keys(value).length > 0,
  {
    message: 'At least one batch field is required.',
  },
);

export const batchStatusSchema = z
  .object({
    status: z.enum(['dispatched', 'delivered', 'cancelled']),
  })
  .strict();

export type CreateBatchInput = z.infer<typeof createBatchSchema>;
export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;

