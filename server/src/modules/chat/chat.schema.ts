import { z } from 'zod';

export const startChatSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(150),
  email: z.string().trim().email('Please enter a valid email address').max(255)
});

export const sendMessageSchema = z.object({
  conversationId: z.string().uuid('Valid conversationId is required'),
  customerId: z.string().uuid('Valid customerId is required'),
  message: z.string().trim().min(1, 'Message cannot be empty').max(2000)
});
