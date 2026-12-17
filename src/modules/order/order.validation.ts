import { z } from 'zod';

import { DISTRICTS } from '../../utils/districts';
import { ORDER_STATUSES } from '../../config/constants';

export const createOrderSchema = z
  .object({
    batchId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid batch ID.'),
    quantityKg: z.number().int('Quantity must be a whole number.').positive('Quantity must be at least 1 kg.'),
    phone: z.string().trim().min(1, 'Phone number is required.').max(30, 'Phone number is too long.'),
    deliveryDistrict: z.enum(DISTRICTS, { message: 'Select a valid delivery district.' }),
    deliveryAddress: z
      .string()
      .trim()
      .min(1, 'Delivery address is required.')
      .max(300, 'Delivery address is too long.'),
  })
  .strict();

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const orderStatusQuerySchema = z
  .object({
    status: z.enum(Object.values(ORDER_STATUSES) as [string, ...string[]]).optional(),
  })
  .strict();
