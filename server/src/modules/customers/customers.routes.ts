import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { listStoreCustomers } from './customers.service';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const customers = await listStoreCustomers(req.authUser!.storeId);
    res.json({ customers });
  } catch (err) {
    next(err);
  }
});

export default router;
