import { z } from 'zod';

export const createFeedbackSchema = z
  .object({
    messageId: z.string().uuid('Valid AI messageId is required'),
    rating: z.enum(['GOOD', 'BAD']),
    correction: z.string().trim().max(5000).nullable().optional(),
    createLesson: z.boolean().optional().default(false)
  })
  .refine(
    (data) => {
      if (data.createLesson && data.rating !== 'BAD') return false;
      if (data.createLesson && (!data.correction || data.correction.trim().length < 2)) return false;
      return true;
    },
    {
      message: 'Creating a lesson requires rating=BAD and a corrected answer'
    }
  );
