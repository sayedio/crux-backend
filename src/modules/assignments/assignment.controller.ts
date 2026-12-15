import type { Request, Response } from 'express';
import { actorFrom } from '@/core/http/actor';
import { sendSuccess } from '@/core/http/response';
import { getValidated } from '@/core/http/validated';
import { doctorPatientParams } from '@/shared';
import { assignmentService } from './assignment.service';

export const assignmentController = {
  /** Idempotent: 201 when the link is new, 200 when it already existed. */
  async assign(req: Request, res: Response) {
    const { doctorId, patientId } = getValidated(req, 'params', doctorPatientParams);
    const { assignment, created } = await assignmentService.assign(doctorId, patientId, actorFrom(req));
    if (created) res.location(`/api/v1/patients/${patientId}/assignments`);
    sendSuccess(res, {
      message: created ? 'Patient assigned to doctor' : 'Patient is already assigned to this doctor',
      data: assignment,
      statusCode: created ? 201 : 200,
    });
  },

  async unassign(req: Request, res: Response) {
    const { doctorId, patientId } = getValidated(req, 'params', doctorPatientParams);
    const assignment = await assignmentService.unassign(doctorId, patientId, actorFrom(req));
    sendSuccess(res, { message: `Removed from Dr. ${assignment.doctor.name}'s list` });
  },
};
