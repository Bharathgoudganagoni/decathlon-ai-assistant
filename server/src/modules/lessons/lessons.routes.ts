import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { createLessonSchema, updateLessonSchema } from './lessons.schema';
import {
  createLessonFromFeedback,
  deleteLesson,
  listStoreLessons,
  retestLessonQuestion,
  updateLesson
} from './lessons.service';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const lessons = await listStoreLessons(req.authUser!.storeId);
    res.json({ lessons });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = createLessonSchema.parse(req.body);
    const lesson = await createLessonFromFeedback({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      sourceFeedbackId: body.sourceFeedbackId,
      question: body.question,
      correctedAnswer: body.correctedAnswer,
      isActive: body.isActive
    });
    res.status(201).json({ lesson });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const body = updateLessonSchema.parse(req.body);
    const lesson = await updateLesson({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      lessonId: req.params.id,
      question: body.question,
      correctedAnswer: body.correctedAnswer,
      isActive: body.isActive
    });
    res.json({ lesson });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    await deleteLesson({
      storeId: req.authUser!.storeId,
      userId: req.authUser!.id,
      lessonId: req.params.id
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/retest', async (req, res, next) => {
  try {
    const result = await retestLessonQuestion({
      storeId: req.authUser!.storeId,
      lessonId: req.params.id
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
