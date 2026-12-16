import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { listAuditLogs } from './audit.service';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    const filterStoreId =
      typeof req.query.storeId === 'string' && req.query.storeId ? req.query.storeId : undefined;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;

    const logs = await listAuditLogs({
      storeId: auth.storeId,
      isHqAdmin: auth.role === 'HQ_ADMIN',
      filterStoreId,
      limit: Number.isFinite(limit) && limit > 0 ? limit : 100
    });

    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
