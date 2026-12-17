import { z } from 'zod';

import { DISTRICTS } from '../../utils/districts';

const nonEmptyString = z.string().trim().min(1);

export const updateProfileSchema = z
  .object({
    name: nonEmptyString.max(100).optional(),
    image: z.string().trim().url('Image must be a valid URL').optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional(),
    district: z.enum(DISTRICTS).optional(),
    address: z.string().trim().max(300).optional(),
    farmName: z.string().trim().max(120).optional(),
  })
  .strict();
