import type { Request, Response } from 'express';
import { actorFrom } from '@/core/http/actor';
import { sendCreated, sendPaginated, sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import {
  createDoctorSchema,
  doctorIdParams,
  doctorOptionsQuerySchema,
  listDoctorsQuerySchema,
  updateDoctorSchema,
  versionQuery,
} from '@/shared';
import { doctorService } from './doctor.service';

export const doctorController = {
  async list(req: Request, res: Response) {
    const query = getValidated(req, 'query', listDoctorsQuerySchema);
    const { items, pagination } = await doctorService.list(query);
    sendPaginated(res, { message: 'Doctors retrieved', items, pagination });
  },

  async facets(_req: Request, res: Response) {
    sendSuccess(res, { message: 'Doctor facets retrieved', data: await doctorService.facets() });
  },

  async options(req: Request, res: Response) {
    const query = getValidated(req, 'query', doctorOptionsQuerySchema);
    sendSuccess(res, { message: 'Doctor options retrieved', data: await doctorService.options(query) });
  },

  async create(req: Request, res: Response) {
    const body = getValidated(req, 'body', createDoctorSchema);
    const doctor = await doctorService.create(body, actorFrom(req));
    sendCreated(res, { message: 'Doctor created', data: doctor, location: `/api/v1/doctors/${doctor.id}` });
  },

  async getById(req: Request, res: Response) {
    const { doctorId } = getValidated(req, 'params', doctorIdParams);
    sendSuccess(res, { message: 'Doctor retrieved', data: await doctorService.getById(doctorId) });
  },

  async update(req: Request, res: Response) {
    const { doctorId } = getValidated(req, 'params', doctorIdParams);
    const body = getValidated(req, 'body', updateDoctorSchema);
    sendSuccess(res, {
      message: 'Doctor updated',
      data: await doctorService.update(doctorId, body, actorFrom(req)),
    });
  },

  async remove(req: Request, res: Response) {
    const { doctorId } = getValidated(req, 'params', doctorIdParams);
    const { version } = getValidated(req, 'query', versionQuery);
    await doctorService.remove(doctorId, version, actorFrom(req));
    sendSuccess(res, { message: 'Doctor deleted' });
  },
};
