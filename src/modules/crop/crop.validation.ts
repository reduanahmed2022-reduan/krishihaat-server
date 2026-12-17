import { z } from 'zod';

import { CROP_CATEGORIES } from '../../config/constants';

const url = z.string().trim().url('Image must be a valid URL').max(500);

export const cropListQuerySchema = z
  .object({
    active: z.enum(['true', 'false']).optional(),
  })
  .strict();

export const createCropSchema = z
  .object({
    name: z.string().trim().min(1, 'Crop name is required').max(100),
    category: z.enum(CROP_CATEGORIES),
    image: url,
    season: z.string().trim().min(1, 'Season is required').max(100),
    description: z.string().trim().min(1, 'Description is required').max(1000),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateCropSchema = createCropSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one crop field is required.',
  });
