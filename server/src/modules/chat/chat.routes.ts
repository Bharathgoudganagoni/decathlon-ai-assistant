import { Router } from 'express';
import { AppError } from '../../utils/errors';
import { sendMessageSchema, startChatSchema } from './chat.schema';
import {
  getPublicConversationHistory,
  getPublicStoreInfo,
  processCustomerMessage,
  startCustomerChat
} from './chat.service';

const router = Router();

router.get('/stores/:slug', async (req, res, next) => {
  try {
    const store = await getPublicStoreInfo(req.params.slug);
    res.json({ store });
  } catch (err) {
    next(err);
  }
});

router.post('/chat/:slug/start', async (req, res, next) => {
  try {
    const body = startChatSchema.parse(req.body);
    const session = await startCustomerChat({
      slug: req.params.slug,
      name: body.name,
      email: body.email
    });
    res.status(201).json(session);
  } catch (err) {
    next(err);
  }
});

router.get('/chat/:slug/conversations/:conversationId/messages', async (req, res, next) => {
  try {
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId : '';
    if (!customerId) {
      throw new AppError('customerId query parameter is required', 400, 'CUSTOMER_ID_REQUIRED');
    }
    const history = await getPublicConversationHistory({
      slug: req.params.slug,
      conversationId: req.params.conversationId,
      customerId
    });
    res.json(history);
  } catch (err) {
    next(err);
  }
});

router.post('/chat/:slug/message', async (req, res, next) => {
  try {
    const body = sendMessageSchema.parse(req.body);
    const reply = await processCustomerMessage({
      slug: req.params.slug,
      conversationId: body.conversationId,
      customerId: body.customerId,
      message: body.message
    });
    res.status(201).json(reply);
  } catch (err) {
    next(err);
  }
});

export default router;
