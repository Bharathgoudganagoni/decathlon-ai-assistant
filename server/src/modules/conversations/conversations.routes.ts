
import { Router } from 'express';
import { withTenantTransaction } from '../../db/tenantContext';
import { requireAuth, requireRole } from '../../middleware/auth';
import { NotFoundError } from '../../utils/errors';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const storeId = req.authUser!.storeId;

    const status =
      req.query.status === 'OPEN' || req.query.status === 'CLOSED'
        ? req.query.status
        : undefined;

    const conversations = await withTenantTransaction(
      { storeId, role: 'STORE_MANAGER' },
      async (tx) => {
        return tx.conversation.findMany({
          where: {
            storeId,
            ...(status ? { status } : {})
          },
          include: {
            customer: {
              select: { id: true, name: true, email: true }
            },
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 1
            },
            _count: {
              select: { messages: true, pendingQuestions: true }
            }
          },
          orderBy: { updatedAt: 'desc' }
        });
      }
    );

    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const storeId = req.authUser!.storeId;

    const conversation = await withTenantTransaction(
      { storeId, role: 'STORE_MANAGER' },
      async (tx) => {
        return tx.conversation.findFirst({
          where: {
            id: req.params.id,
            storeId
          },
          include: {
            customer: true,
            messages: {
              orderBy: { createdAt: 'asc' },
              include: {
                answerFeedback: {
                  include: { lessons: true }
                }
              }
            },
            pendingQuestions: {
              orderBy: { createdAt: 'asc' },
              include: {
                emailLogs: {
                  orderBy: { createdAt: 'desc' }
                }
              }
            }
          }
        });
      }
    );

    if (!conversation) {
      throw new NotFoundError('Conversation not found');
    }

    res.json({ conversation });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', async (req, res, next) => {
  try {
    const storeId = req.authUser!.storeId;
    const nextStatus =
      req.body?.status === 'CLOSED' ? 'CLOSED' : 'OPEN';

    const updated = await withTenantTransaction(
      { storeId, role: 'STORE_MANAGER' },
      async (tx) => {
        const existing = await tx.conversation.findFirst({
          where: {
            id: req.params.id,
            storeId
          }
        });

        if (!existing) {
          throw new NotFoundError('Conversation not found');
        }

        return tx.conversation.update({
          where: { id: existing.id },
          data: { status: nextStatus }
        });
      }
    );

    res.json({ conversation: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
