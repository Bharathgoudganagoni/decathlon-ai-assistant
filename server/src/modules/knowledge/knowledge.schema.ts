import { z } from 'zod';

export const createTextKnowledgeSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(255),
  content: z.string().trim().min(5, 'Content must be at least 5 characters'),
  isActive: z.boolean().optional().default(true)
});

export const updateKnowledgeSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  content: z.string().trim().min(5).optional(),
  isActive: z.boolean().optional()
});

export const priceEntryInputSchema = z
  .object({
    productName: z.string().trim().min(1).max(255),
    sku: z.string().trim().max(100).nullable().optional(),
    price: z.coerce.number().min(0, 'Price must be non-negative'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code (e.g., INR)'),
    validFrom: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
    validUntil: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional()
  })
  .refine(
    (entry) => {
      if (!entry.validFrom || !entry.validUntil) return true;
      return new Date(entry.validUntil) > new Date(entry.validFrom);
    },
    { message: 'validUntil must be later than validFrom' }
  );

export const createPriceListJsonSchema = z.object({
  title: z.string().trim().min(2).max(255),
  isActive: z.boolean().optional().default(true),
  entries: z.array(priceEntryInputSchema).min(1, 'At least one price entry is required')
});
