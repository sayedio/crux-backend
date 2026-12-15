import type { DoctorSummary, PatientDto, PatientListItemDto, PatientOptionDto, UserRef } from '@/shared';
import { taxonomyRef, type LabelMap } from '../doctors/doctor.mapper';
import { ageFromDob, dateToDateOnly } from './patient.derived';
import type { PatientRecord } from './patient.model';
import type { PatientListRecord, PatientOptionRecord } from './patient.repository';

export const toPatientListItem = (
  p: PatientListRecord,
  conditionLabels: LabelMap,
  doctorsById: ReadonlyMap<string, DoctorSummary>,
): PatientListItemDto => ({
  id: String(p._id),
  code: p.code,
  name: p.name,
  age: ageFromDob(p.dateOfBirth),
  gender: p.gender,
  phone: p.phone,
  condition: taxonomyRef(p.condition, conditionLabels),
  severity: p.severity,
  careStatus: p.careStatus,
  intakeDate: dateToDateOnly(p.intakeDate),
  doctors: p.doctorIds.flatMap((id) => {
    const d = doctorsById.get(String(id));
    return d ? [d] : [];
  }),
  activeDoctorCount: p.activeDoctorCount,
});

export const toPatientDto = (
  p: PatientRecord,
  conditionLabels: LabelMap,
  doctorsById: ReadonlyMap<string, DoctorSummary>,
  refs: { createdBy: UserRef | null; updatedBy: UserRef | null },
): PatientDto => ({
  ...toPatientListItem(p, conditionLabels, doctorsById),
  dateOfBirth: dateToDateOnly(p.dateOfBirth),
  email: p.email ?? null,
  bloodGroup: p.bloodGroup ?? null,
  address: p.address ?? null,
  dischargedAt: p.dischargedAt ? dateToDateOnly(p.dischargedAt) : null,
  notes: p.notes ?? null,
  version: p.version,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
  createdBy: refs.createdBy,
  updatedBy: refs.updatedBy,
});

export const toPatientOption = (p: PatientOptionRecord, conditionLabels: LabelMap): PatientOptionDto => ({
  id: String(p._id),
  code: p.code,
  name: p.name,
  age: ageFromDob(p.dateOfBirth),
  condition: taxonomyRef(p.condition, conditionLabels),
  activeDoctorCount: p.activeDoctorCount,
});
