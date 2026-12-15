import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { adminLimiter, authSensitiveLimiter, readLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import {
  createUserSchema,
  listUsersQuerySchema,
  PERMISSIONS as P,
  resetUserPasswordSchema,
  updateUserSchema,
  userIdParams,
} from '@/shared';
import { userController } from './user.controller';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  readLimiter,
  authorize(P.USER_READ),
  validate({ query: listUsersQuerySchema }),
  userController.list,
);
router.post(
  '/',
  adminLimiter,
  authorize(P.USER_MANAGE),
  validate({ body: createUserSchema }),
  userController.create,
);
router.get(
  '/:userId',
  readLimiter,
  authorize(P.USER_READ),
  validate({ params: userIdParams }),
  userController.getById,
);
router.patch(
  '/:userId',
  adminLimiter,
  authorize(P.USER_MANAGE),
  validate({ params: userIdParams, body: updateUserSchema }),
  userController.update,
);
router.post(
  '/:userId/password',
  authSensitiveLimiter,
  authorize(P.USER_MANAGE),
  validate({ params: userIdParams, body: resetUserPasswordSchema }),
  userController.resetPassword,
);

export { router as userRoutes };
