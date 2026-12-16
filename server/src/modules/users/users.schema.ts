import { z } from 'zod';

export const createManagerSchema = z.object({
  storeId: z.string().uuid('Valid storeId is required'),
  name: z.string().trim().min(2).max(150),
  email: z.string().trim().email('Valid email is required').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  isActive: z.boolean().optional().default(true)
});

export const updateManagerSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().max(255).optional(),
  password: z.string().min(8).optional(),
  storeId: z.string().uuid().optional(),
  isActive: z.boolean().optional()
});
