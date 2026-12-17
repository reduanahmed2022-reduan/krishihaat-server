import { z } from 'zod';

import { BATCH_SORT_OPTIONS, CROP_CATEGORIES, DEFAULT_PAGE_SIZE } from '../../config/constants';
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
  })
  .strict();

export type BatchListQuery = z.infer<typeof batchListQuerySchema>;
