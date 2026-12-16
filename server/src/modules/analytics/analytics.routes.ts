import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import {
  getHqDashboardAnalytics,
  getHqStoreAnalytics,
  getStoreDashboardAnalytics
} from './analytics.service';

const router = Router();

router.use(requireAuth);

router.get('/hq', requireRole('HQ_ADMIN'), async (_req, res, next) => {
  try {
    const data = await getHqDashboardAnalytics();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/hq/stores/:storeId', requireRole('HQ_ADMIN'), async (req, res, next) => {
  try {
    const data = await getHqStoreAnalytics(req.params.storeId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/store', requireRole('STORE_MANAGER'), async (req, res, next) => {
  try {
    const data = await getStoreDashboardAnalytics(req.authUser!.storeId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
