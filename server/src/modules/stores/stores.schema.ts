import { z } from 'zod';
import { isValidIanaTimezone } from '../store-settings/openingHours';
import { weeklyHoursSchema } from '../store-settings/storeSettings.schema';

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const createStoreSchema = z.object({
  name: z.string().trim().min(2, 'Store name must be at least 2 characters').max(150),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(150)
    .regex(slugRegex, 'Slug can only contain lowercase letters, numbers, and hyphens')
    .refine((s) => s !== 'head-office', 'The slug "head-office" is reserved'),
  address: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  timezone: z
    .string()
    .trim()
    .default('Asia/Kolkata')
    .refine(isValidIanaTimezone, 'Must be a valid IANA timezone'),
  openingHours: weeklyHoursSchema.optional(),
  isActive: z.boolean().optional().default(true)
});

export const updateStoreSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(150)
    .regex(slugRegex, 'Slug can only contain lowercase letters, numbers, and hyphens')
    .refine((s) => s !== 'head-office', 'The slug "head-office" is reserved')
    .optional(),
  address: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  timezone: z
    .string()
    .trim()
    .refine(isValidIanaTimezone, 'Must be a valid IANA timezone')
    .optional(),
  openingHours: weeklyHoursSchema.optional(),
  isActive: z.boolean().optional()
});
