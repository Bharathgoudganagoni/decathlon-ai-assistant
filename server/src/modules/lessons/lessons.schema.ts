import { z } from 'zod';

export const createLessonSchema = z.object({
  sourceFeedbackId: z.string().uuid('Valid sourceFeedbackId is required'),
  question: z.string().trim().min(2).max(2000).optional(),
  correctedAnswer: z.string().trim().min(2, 'Corrected answer is required').max(5000),
  isActive: z.boolean().optional().default(true)
});

export const updateLessonSchema = z.object({
  question: z.string().trim().min(2).max(2000).optional(),
  correctedAnswer: z.string().trim().min(2).max(5000).optional(),
  isActive: z.boolean().optional()
});
