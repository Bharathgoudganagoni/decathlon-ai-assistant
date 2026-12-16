import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { requireAuth, requireRole } from '../../middleware/auth';
import { updateStoreSettingsSchema, upsertExceptionSchema } from './storeSettings.schema';
import {
  deleteStoreHoursException,
  getStoreSettings,
  updateStoreSettings,
  upsertStoreHoursException
} from './storeSettings.service';

const router = Router();

router.use(requireAuth, requireRole('STORE_MANAGER'));

router.get('/', async (req, res, next) => {
  try {
    const data = await getStoreSettings(req.authUser!.storeId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.patch('/', async (req, res, next) => {
  try {
    const body = updateStoreSettingsSchema.parse(req.body);
    const updated = await updateStoreSettings(req.authUser!.storeId, req.authUser!.id, {
      ...body,
      openingHours: body.openingHours as Prisma.InputJsonValue | undefined
    });
    res.json({ store: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/exceptions', async (req, res, next) => {
  try {
    const body = upsertExceptionSchema.parse(req.body);
    const exception = await upsertStoreHoursException(req.authUser!.storeId, req.authUser!.id, {
      ...body,
      openingHours: body.openingHours as Prisma.InputJsonValue | null | undefined
    });
    res.status(201).json({ exception });
  } catch (err) {
    next(err);
  }
});

router.delete('/exceptions/:id', async (req, res, next) => {
  try {
    await deleteStoreHoursException(req.authUser!.storeId, req.authUser!.id, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
