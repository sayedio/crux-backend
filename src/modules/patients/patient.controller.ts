import type { Request, Response } from 'express';
import { actorFrom } from '@/core/http/actor';
import { sendCreated, sendPaginated, sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import {
  createPatientSchema,
  createPatientUnderDoctorSchema,
  doctorIdParams,
  listDoctorPatientsQuerySchema,
  listPatientsQuerySchema,
  patientIdParams,
  patientOptionsQuerySchema,
  updatePatientSchema,
  versionQuery,
} from '@/shared';
import { assignmentService } from '../assignments/assignment.service';
import { patientService } from './patient.service';

export const patientController = {
  async list(req: Request, res: Response) {
    const query = getValidated(req, 'query', listPatientsQuerySchema);
    const { items, pagination } = await patientService.list(query);
    sendPaginated(res, { message: 'Patients retrieved', items, pagination });
  },

  async options(req: Request, res: Response) {
    const query = getValidated(req, 'query', patientOptionsQuerySchema);
    sendSuccess(res, { message: 'Patient options retrieved', data: await patientService.options(query) });
  },

  async create(req: Request, res: Response) {
    const body = getValidated(req, 'body', createPatientSchema);
    const patient = await patientService.create(body, actorFrom(req));
    sendCreated(res, {
      message: 'Patient created',
      data: patient,
      location: `/api/v1/patients/${patient.id}`,
    });
  },

  async getById(req: Request, res: Response) {
    const { patientId } = getValidated(req, 'params', patientIdParams);
    sendSuccess(res, { message: 'Patient retrieved', data: await patientService.getById(patientId) });
  },

  async update(req: Request, res: Response) {
    const { patientId } = getValidated(req, 'params', patientIdParams);
    const body = getValidated(req, 'body', updatePatientSchema);
    sendSuccess(res, {
      message: 'Patient updated',
      data: await patientService.update(patientId, body, actorFrom(req)),
    });
  },

  async remove(req: Request, res: Response) {
    const { patientId } = getValidated(req, 'params', patientIdParams);
    const { version } = getValidated(req, 'query', versionQuery);
    await patientService.remove(patientId, version, actorFrom(req));
    sendSuccess(res, { message: 'Patient deleted' });
  },

  async assignments(req: Request, res: Response) {
    const { patientId } = getValidated(req, 'params', patientIdParams);
    sendSuccess(res, {
      message: 'Patient assignments retrieved',
      data: await assignmentService.listForPatient(patientId),
    });
  },

  // ---- nested under /doctors/:doctorId/patients ----
  async listForDoctor(req: Request, res: Response) {
    const { doctorId } = getValidated(req, 'params', doctorIdParams);
    const query = getValidated(req, 'query', listDoctorPatientsQuerySchema);
    const { items, pagination } = await patientService.listForDoctor(doctorId, query);
    sendPaginated(res, { message: "Doctor's patients retrieved", items, pagination });
  },

  async createUnderDoctor(req: Request, res: Response) {
    const { doctorId } = getValidated(req, 'params', doctorIdParams);
    const body = getValidated(req, 'body', createPatientUnderDoctorSchema);
    const patient = await patientService.createUnderDoctor(doctorId, body, actorFrom(req));
    sendCreated(res, {
      message: 'Patient created and assigned',
      data: patient,
      location: `/api/v1/patients/${patient.id}`,
    });
  },
};
