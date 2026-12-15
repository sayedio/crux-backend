import type { Request, Response } from 'express';
import { sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import {
  distributionQuerySchema,
  patientsPerDoctorQuerySchema,
  summaryQuerySchema,
  trendsQuerySchema,
} from '@/shared';
import { analyticsService } from './analytics.service';

export const analyticsController = {
  async summary(req: Request, res: Response) {
    const query = getValidated(req, 'query', summaryQuerySchema);
    sendSuccess(res, { message: 'Summary retrieved', data: await analyticsService.summary(query) });
  },
  async trends(req: Request, res: Response) {
    const query = getValidated(req, 'query', trendsQuerySchema);
    sendSuccess(res, { message: 'Trend retrieved', data: await analyticsService.trends(query) });
  },
  async patientsPerDoctor(req: Request, res: Response) {
    const query = getValidated(req, 'query', patientsPerDoctorQuerySchema);
    sendSuccess(res, {
      message: 'Patients per doctor retrieved',
      data: await analyticsService.patientsPerDoctor(query),
    });
  },
  async distribution(req: Request, res: Response) {
    const query = getValidated(req, 'query', distributionQuerySchema);
    sendSuccess(res, { message: 'Distribution retrieved', data: await analyticsService.distribution(query) });
  },
};
