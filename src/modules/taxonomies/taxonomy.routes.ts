import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { adminLimiter, readLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import {
  createTaxonomySchema,
  listTaxonomiesQuerySchema,
  PERMISSIONS as P,
  taxonomyIdParams,
  updateTaxonomySchema,
} from '@/shared';
import { taxonomyController } from './taxonomy.controller';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  readLimiter,
  authorize(P.TAXONOMY_READ),
  validate({ query: listTaxonomiesQuerySchema }),
  taxonomyController.list,
);
router.post(
  '/',
  adminLimiter,
  authorize(P.TAXONOMY_MANAGE),
  validate({ body: createTaxonomySchema }),
  taxonomyController.create,
);
router.patch(
  '/:taxonomyId',
  adminLimiter,
  authorize(P.TAXONOMY_MANAGE),
  validate({ params: taxonomyIdParams, body: updateTaxonomySchema }),
  taxonomyController.update,
);
router.delete(
  '/:taxonomyId',
  adminLimiter,
  authorize(P.TAXONOMY_MANAGE),
  validate({ params: taxonomyIdParams }),
  taxonomyController.remove,
);

export { router as taxonomyRoutes };
