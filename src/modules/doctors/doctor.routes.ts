import { Router } from 'express';
import { authenticate } from '@/middlewares/authenticate';
import { authorize } from '@/middlewares/authorize';
import { methodLimiter } from '@/middlewares/rate-limit';
import { validate } from '@/middlewares/validate';
import {
  createDoctorSchema,
  createPatientUnderDoctorSchema,
  doctorIdParams,
  doctorPatientParams,
  listDoctorPatientsQuerySchema,
  doctorOptionsQuerySchema,
  listDoctorsQuerySchema,
  PERMISSIONS as P,
  updateDoctorSchema,
  versionQuery,
} from '@/shared';
import { assignmentController } from '../assignments/assignment.controller';
import { patientController } from '../patients/patient.controller';
import { doctorController } from './doctor.controller';

const router = Router();
router.use(authenticate, methodLimiter); // GET → read tier, everything else → write tier

router.get('/', authorize(P.DOCTOR_READ), validate({ query: listDoctorsQuerySchema }), doctorController.list);
router.get('/facets', authorize(P.DOCTOR_READ), doctorController.facets);
router.get(
  '/options',
  authorize(P.DOCTOR_READ),
  validate({ query: doctorOptionsQuerySchema }),
  doctorController.options,
);
router.post('/', authorize(P.DOCTOR_CREATE), validate({ body: createDoctorSchema }), doctorController.create);
router.get(
  '/:doctorId',
  authorize(P.DOCTOR_READ),
  validate({ params: doctorIdParams }),
  doctorController.getById,
);
router.patch(
  '/:doctorId',
  authorize(P.DOCTOR_UPDATE),
  validate({ params: doctorIdParams, body: updateDoctorSchema }),
  doctorController.update,
);
router.delete(
  '/:doctorId',
  authorize(P.DOCTOR_DELETE),
  validate({ params: doctorIdParams, query: versionQuery }),
  doctorController.remove,
);

// ---- a doctor's patients (list / create-and-assign / assign / unassign) ----
router.get(
  '/:doctorId/patients',
  authorize(P.PATIENT_READ),
  validate({ params: doctorIdParams, query: listDoctorPatientsQuerySchema }),
  patientController.listForDoctor,
);
router.post(
  '/:doctorId/patients',
  authorize(P.PATIENT_CREATE),
  validate({ params: doctorIdParams, body: createPatientUnderDoctorSchema }),
  patientController.createUnderDoctor,
);
router.put(
  '/:doctorId/patients/:patientId',
  authorize(P.ASSIGNMENT_MANAGE),
  validate({ params: doctorPatientParams }),
  assignmentController.assign,
);
router.delete(
  '/:doctorId/patients/:patientId',
  authorize(P.ASSIGNMENT_MANAGE),
  validate({ params: doctorPatientParams }),
  assignmentController.unassign,
);

export { router as doctorRoutes };
