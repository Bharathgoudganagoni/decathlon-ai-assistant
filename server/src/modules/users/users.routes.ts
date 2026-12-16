import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth';
import { createManagerSchema, updateManagerSchema } from './users.schema';
import { createStoreManager, listStoreManagers, updateStoreManager } from './users.service';

const router = Router();

router.use(requireAuth, requireRole('HQ_ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const storeId = typeof req.query.storeId === 'string' && req.query.storeId ? req.query.storeId : undefined;
    const users = await listStoreManagers(storeId);
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = createManagerSchema.parse(req.body);
    const user = await createStoreManager(req.authUser!.id, req.authUser!.storeId, body);
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const body = updateManagerSchema.parse(req.body);
    const user = await updateStoreManager(
      req.authUser!.id,
      req.authUser!.storeId,
      req.params.id,
      body
    );
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

export default router;
