import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { requireAuth, requireRole } from '../../middleware/auth';
import { createStoreSchema, updateStoreSchema } from './stores.schema';
import {
  createRetailStore,
  getStoreById,
  listRetailStores,
  updateRetailStore
} from './stores.service';

const router = Router();

router.use(requireAuth);

// Store manager (or HQ) gets their own bound store details
router.get('/mine', async (req, res, next) => {
  try {
    const store = await getStoreById(req.authUser!.storeId);
    res.json({ store });
  } catch (err) {
    next(err);
  }
});

// HQ Admin endpoints
router.get('/', requireRole('HQ_ADMIN'), async (_req, res, next) => {
  try {
    const stores = await listRetailStores(true);
    res.json({ stores });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireRole('HQ_ADMIN'), async (req, res, next) => {
  try {
    const store = await getStoreById(req.params.id);
    res.json({ store });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole('HQ_ADMIN'), async (req, res, next) => {
  try {
    const body = createStoreSchema.parse(req.body);
    const store = await createRetailStore(req.authUser!.id, req.authUser!.storeId, {
      ...body,
      openingHours: body.openingHours as Prisma.InputJsonValue | undefined
    });
    res.status(201).json({ store });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole('HQ_ADMIN'), async (req, res, next) => {
  try {
    const body = updateStoreSchema.parse(req.body);
    const store = await updateRetailStore(
      req.authUser!.id,
      req.authUser!.storeId,
      req.params.id,
      {
        ...body,
        openingHours: body.openingHours as Prisma.InputJsonValue | undefined
      }
    );
    res.json({ store });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/status', requireRole('HQ_ADMIN'), async (req, res, next) => {
  try {
    const isActive = Boolean(req.body?.isActive);
    const store = await updateRetailStore(
      req.authUser!.id,
      req.authUser!.storeId,
      req.params.id,
      { isActive }
    );
    res.json({ store });
  } catch (err) {
    next(err);
  }
});

export default router;
