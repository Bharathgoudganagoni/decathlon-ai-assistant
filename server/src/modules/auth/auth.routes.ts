import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import {
  changePasswordController,
  loginController,
  logoutController,
  meController,
  refreshController
} from './auth.controller';

const router = Router();

router.post('/login', loginController);
router.post('/refresh', refreshController);
router.post('/logout', logoutController);
router.get('/me', requireAuth, meController);
router.post('/change-password', requireAuth, changePasswordController);

export default router;
