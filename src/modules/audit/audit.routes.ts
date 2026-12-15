import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { readLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import { listAuditLogsQuerySchema, PERMISSIONS as P } from '@/shared';
import { auditController } from './audit.controller';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  readLimiter,
  authorize(P.AUDIT_READ),
  validate({ query: listAuditLogsQuerySchema }),
  auditController.list,
);

export { router as auditRoutes };
