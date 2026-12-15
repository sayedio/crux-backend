import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import {
  authSensitiveLimiter,
  loginByAccountLimiter,
  loginByIpLimiter,
  methodLimiter,
  readLimiter,
  refreshLimiter,
} from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import { authController } from './auth.controller';
import { changePasswordSchema, loginSchema } from './auth.validation';

const router = Router();

// Public (the global limiter already applies)
router.get('/csrf', authController.csrf);
router.post(
  '/login',
  loginByIpLimiter,
  loginByAccountLimiter,
  validate({ body: loginSchema }),
  authController.login,
);
router.post('/refresh', refreshLimiter, authController.refresh);
router.post('/logout', authController.logout);

// Authenticated
router.post('/logout-all', authenticate, methodLimiter, authController.logoutAll);
router.get('/me', authenticate, readLimiter, authController.me);
router.patch(
  '/me/password',
  authenticate,
  authSensitiveLimiter,
  validate({ body: changePasswordSchema }),
  authController.changePassword,
);

export { router as authRoutes };
