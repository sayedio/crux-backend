import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { methodLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import {
  createPatientSchema,
  listPatientsQuerySchema,
  patientIdParams,
  patientOptionsQuerySchema,
  PERMISSIONS as P,
  updatePatientSchema,
  versionQuery,
} from '@/shared';
import { patientController } from './patient.controller';

const router = Router();
router.use(authenticate, methodLimiter);

router.get(
  '/',
  authorize(P.PATIENT_READ),
  validate({ query: listPatientsQuerySchema }),
  patientController.list,
);
router.get(
  '/options',
  authorize(P.PATIENT_READ),
  validate({ query: patientOptionsQuerySchema }),
  patientController.options,
);
router.post(
  '/',
  authorize(P.PATIENT_CREATE),
  validate({ body: createPatientSchema }),
  patientController.create,
);
router.get(
  '/:patientId',
  authorize(P.PATIENT_READ),
  validate({ params: patientIdParams }),
  patientController.getById,
);
router.get(
  '/:patientId/assignments',
  authorize(P.PATIENT_READ),
  validate({ params: patientIdParams }),
  patientController.assignments,
);
router.patch(
  '/:patientId',
  authorize(P.PATIENT_UPDATE),
  validate({ params: patientIdParams, body: updatePatientSchema }),
  patientController.update,
);
router.delete(
  '/:patientId',
  authorize(P.PATIENT_DELETE),
  validate({ params: patientIdParams, query: versionQuery }),
  patientController.remove,
);

export { router as patientRoutes };
