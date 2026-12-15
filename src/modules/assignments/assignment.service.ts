import { Types, type ClientSession } from 'mongoose';
import { isDuplicateKeyError } from '@/core/db/mongo-errors';
import { withTransaction } from '@/core/db/transaction';
import { AppError } from '@/core/errors/app-error';
import { eventBus } from '@/core/events/event-bus';
import { LIMITS } from '@/config/constants';
import { ERROR_CODES, type AssignmentDto } from '@/shared';
import type { Actor } from '../auth/auth.types';
import { doctorRepository } from '../doctors/doctor.repository';
import { patientRepository } from '../patients/patient.repository';
import type { AssignmentRecord } from './assignment.model';
import { assignmentRepository } from './assignment.repository';
import { toAssignmentDtos } from './assignment.mapper';

/**
 * THE ONLY WRITER of the denormalized fields `patients.doctorIds`, `patients.activeDoctorCount` and
 * `doctors.activePatientCount` (DATABASE_DESIGN §7). Every mutation of the link runs in a transaction so
 * the assignment row and both counters can never drift apart.
 */

const doctorNotFound = () => AppError.notFound('Doctor not found.', ERROR_CODES.DOCTOR_NOT_FOUND);
const patientNotFound = () => AppError.notFound('Patient not found.', ERROR_CODES.PATIENT_NOT_FOUND);

export interface AssignOutcome {
  assignment: AssignmentRecord;
  created: boolean;
}

/** Idempotent link of one doctor to one patient. Must be called inside a transaction. */
export async function assignInSession(
  doctorId: Types.ObjectId,
  patientId: Types.ObjectId,
  actorId: Types.ObjectId,
  session: ClientSession,
): Promise<AssignOutcome> {
  // Sequential on purpose: a transaction session must not run operations concurrently.
  const doctor = await doctorRepository.findByIdInSession(doctorId, session);
  const patient = await patientRepository.findByIdInSession(patientId, session);
  if (!doctor) throw doctorNotFound();
  if (!patient) throw patientNotFound();

  const existing = await assignmentRepository.findActive(doctorId, patientId, session);
  if (existing) return { assignment: existing, created: false };

  if (patient.activeDoctorCount >= LIMITS.MAX_ACTIVE_DOCTORS_PER_PATIENT) {
    throw AppError.unprocessable(
      `A patient can have at most ${LIMITS.MAX_ACTIVE_DOCTORS_PER_PATIENT} doctors.`,
      ERROR_CODES.PATIENT_DOCTOR_LIMIT,
    );
  }

  let assignment: AssignmentRecord;
  try {
    assignment = await assignmentRepository.insertActive(doctorId, patientId, actorId, session);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw AppError.conflict(
        'This patient is already assigned to that doctor.',
        ERROR_CODES.PATIENT_ALREADY_ASSIGNED,
      );
    }
    throw err;
  }

  const linked = await patientRepository.linkDoctor(patientId, doctorId, session);
  if (!linked) {
    throw AppError.unprocessable(
      `A patient can have at most ${LIMITS.MAX_ACTIVE_DOCTORS_PER_PATIENT} doctors.`,
      ERROR_CODES.PATIENT_DOCTOR_LIMIT,
    );
  }
  await doctorRepository.adjustPatientCount(doctorId, 1, session);
  return { assignment, created: true };
}

/** Ends every active link of a patient (patient deleted). Must be called inside a transaction. */
export async function endAllForPatientInSession(
  patientId: Types.ObjectId,
  actorId: Types.ObjectId,
  session: ClientSession,
): Promise<AssignmentRecord[]> {
  const ended = await assignmentRepository.endAllForPatient(patientId, actorId, 'PATIENT_DELETED', session);
  await doctorRepository.bulkAdjustPatientCount(
    ended.map((a) => ({ id: a.doctorId, by: -1 })),
    session,
  );
  return ended;
}

const oid = (id: string) => new Types.ObjectId(id);

export const assignmentService = {
  async assign(
    doctorId: string,
    patientId: string,
    actor: Actor,
  ): Promise<{ assignment: AssignmentDto; created: boolean }> {
    const outcome = await withTransaction((session) =>
      assignInSession(oid(doctorId), oid(patientId), oid(actor.userId), session),
    );
    const [dto] = await toAssignmentDtos([outcome.assignment]);
    if (!dto) throw patientNotFound();
    if (outcome.created) await eventBus.emit('assignment.created', { assignment: dto, actor });
    return { assignment: dto, created: outcome.created };
  },

  async unassign(doctorId: string, patientId: string, actor: Actor): Promise<AssignmentDto> {
    const ended = await withTransaction(async (session) => {
      const doctor = await doctorRepository.findByIdInSession(oid(doctorId), session);
      const patient = await patientRepository.findByIdInSession(patientId, session);
      if (!doctor) throw doctorNotFound();
      if (!patient) throw patientNotFound();

      const record = await assignmentRepository.endActive(
        oid(doctorId),
        oid(patientId),
        oid(actor.userId),
        'REMOVED_FROM_DOCTOR',
        session,
      );
      if (!record) {
        throw AppError.notFound(
          'This patient is not assigned to that doctor.',
          ERROR_CODES.ASSIGNMENT_NOT_FOUND,
        );
      }
      await patientRepository.unlinkDoctor(oid(patientId), oid(doctorId), session);
      await doctorRepository.adjustPatientCount(oid(doctorId), -1, session);
      return record;
    });
    const [dto] = await toAssignmentDtos([ended]);
    if (!dto) throw patientNotFound();
    await eventBus.emit('assignment.ended', { assignment: dto, actor });
    return dto;
  },

  /** A patient's assignment history, active links first, then ended ones (newest first). */
  async listForPatient(patientId: string): Promise<AssignmentDto[]> {
    const patient = await patientRepository.findById(patientId);
    if (!patient) throw patientNotFound();
    const records = await assignmentRepository.listForPatient(oid(patientId));
    const dtos = await toAssignmentDtos(records);
    // stable: keeps the newest-first order inside each group
    return [...dtos.filter((d) => d.status === 'ACTIVE'), ...dtos.filter((d) => d.status !== 'ACTIVE')];
  },
};
