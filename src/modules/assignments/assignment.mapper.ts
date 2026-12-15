import type { Types } from 'mongoose';
import type { AssignmentDto } from '@/shared';
import { loadDoctorSummaries } from '../doctors/doctor.summaries';
import { patientRepository } from '../patients/patient.repository';
import { userRepository } from '../users/user.repository';
import type { AssignmentRecord } from './assignment.model';

/** Builds assignment DTOs with 3 batched lookups (doctors, patients, users) regardless of list size. */
export async function toAssignmentDtos(records: AssignmentRecord[]): Promise<AssignmentDto[]> {
  if (records.length === 0) return [];
  const userIds = records.flatMap((r) => [r.assignedBy, r.endedBy]);
  const [doctors, patients, users] = await Promise.all([
    loadDoctorSummaries(
      records.map((r) => r.doctorId),
      { withDeleted: true },
    ),
    patientRepository.findSummariesByIds(records.map((r) => r.patientId)),
    userRepository.findRefs(userIds as (Types.ObjectId | null)[]),
  ]);
  const patientById = new Map(patients.map((p) => [String(p._id), p]));

  return records.flatMap((r) => {
    const doctor = doctors.get(String(r.doctorId));
    const patient = patientById.get(String(r.patientId));
    if (!doctor || !patient) return [];
    return [
      {
        id: String(r._id),
        doctor,
        patient: { id: String(patient._id), code: patient.code, name: patient.name },
        status: r.status,
        assignedAt: r.assignedAt.toISOString(),
        assignedBy: r.assignedBy ? (users.get(String(r.assignedBy)) ?? null) : null,
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        endedBy: r.endedBy ? (users.get(String(r.endedBy)) ?? null) : null,
        endReason: r.endReason,
      },
    ];
  });
}
