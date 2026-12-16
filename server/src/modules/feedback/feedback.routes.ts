import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { createFeedbackSchema } from './feedback.schema';
import {
  listAiMessagesForReview,
  listStoreFeedback,
  submitAnswerFeedback
} from './feedback.service';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const rating =
      req.query.rating === 'GOOD' || req.query.rating === 'BAD' ? req.query.rating : undefined;
    const feedback = await listStoreFeedback({
      storeId: req.authUser!.storeId,
      rating
    });
    res.json({ feedback });
  } catch (err) {
    next(err);
  }
});

router.get('/messages', async (req, res, next) => {
  try {
    const messages = await listAiMessagesForReview(req.authUser!.storeId);
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = createFeedbackSchema.parse(req.body);
    const result = await submitAnswerFeedback({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      messageId: body.messageId,
      rating: body.rating,
      correction: body.correction,
      createLesson: body.createLesson
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
