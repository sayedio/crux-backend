import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { analyticsLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import {
  distributionQuerySchema,
  patientsPerDoctorQuerySchema,
  PERMISSIONS as P,
  summaryQuerySchema,
  trendsQuerySchema,
} from '@/shared';
import { analyticsController } from './analytics.controller';

const router = Router();
router.use(authenticate, analyticsLimiter, authorize(P.ANALYTICS_READ));

router.get('/summary', validate({ query: summaryQuerySchema }), analyticsController.summary);
router.get('/trends', validate({ query: trendsQuerySchema }), analyticsController.trends);
router.get(
  '/patients-per-doctor',
  validate({ query: patientsPerDoctorQuerySchema }),
  analyticsController.patientsPerDoctor,
);
router.get('/distribution', validate({ query: distributionQuerySchema }), analyticsController.distribution);

export { router as analyticsRoutes };
