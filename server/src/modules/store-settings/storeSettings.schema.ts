import { z } from 'zod';
import { isValidIanaTimezone } from './openingHours';

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const periodSchema = z
  .object({
    open: z.string().regex(timeRegex, 'Open time must be HH:MM'),
    close: z.string().regex(timeRegex, 'Close time must be HH:MM')
  })
  .refine((p) => p.close > p.open, {
    message: 'Close time must be after open time'
  });

export const dayScheduleSchema = z.object({
  isClosed: z.boolean(),
  periods: z.array(periodSchema).max(4)
});

export const weeklyHoursSchema = z.object({
  monday: dayScheduleSchema,
  tuesday: dayScheduleSchema,
  wednesday: dayScheduleSchema,
  thursday: dayScheduleSchema,
  friday: dayScheduleSchema,
  saturday: dayScheduleSchema,
  sunday: dayScheduleSchema
});

export const updateStoreSettingsSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  address: z.string().trim().max(500).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  timezone: z
    .string()
    .trim()
    .refine(isValidIanaTimezone, 'Must be a valid IANA timezone (e.g., Asia/Kolkata)')
    .optional(),
  openingHours: weeklyHoursSchema.optional()
});

export const upsertExceptionSchema = z.object({
  exceptionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  isClosed: z.boolean(),
  openingHours: dayScheduleSchema.nullable().optional(),
  reason: z.string().trim().max(255).nullable().optional()
});
