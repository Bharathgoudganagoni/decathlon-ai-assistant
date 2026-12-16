import { z } from 'zod';

export const answerPendingSchema = z.object({
  answer: z.string().trim().min(2, 'Answer must be at least 2 characters').max(5000)
});

export const addPendingToKnowledgeSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  content: z.string().trim().min(5).optional()
});
