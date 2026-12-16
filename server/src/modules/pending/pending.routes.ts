import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { addPendingToKnowledgeSchema, answerPendingSchema } from './pending.schema';
import {
  addPendingAnswerToKnowledge,
  answerPendingQuestion,
  listPendingQuestions,
  retryPendingQuestionEmail
} from './pending.service';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const status =
      req.query.status === 'PENDING' ||
      req.query.status === 'ANSWERED' ||
      req.query.status === 'CLOSED'
        ? req.query.status
        : undefined;

    const pendingQuestions = await listPendingQuestions({
      storeId: req.authUser!.storeId,
      status
    });
    res.json({ pendingQuestions });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/answer', async (req, res, next) => {
  try {
    const body = answerPendingSchema.parse(req.body);
    const result = await answerPendingQuestion({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      pendingQuestionId: req.params.id,
      answer: body.answer
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/retry-email', async (req, res, next) => {
  try {
    const result = await retryPendingQuestionEmail({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      pendingQuestionId: req.params.id
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/:id/add-to-knowledge', async (req, res, next) => {
  try {
    const body = addPendingToKnowledgeSchema.parse(req.body ?? {});
    const knowledgeItem = await addPendingAnswerToKnowledge({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      pendingQuestionId: req.params.id,
      title: body.title,
      content: body.content
    });
    res.status(201).json({ knowledgeItem });
  } catch (err) {
    next(err);
  }
});

export default router;
