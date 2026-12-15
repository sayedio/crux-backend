import type { SortSpec } from '@/core/db/pagination';
import type { PatientSort } from '@/shared';

export const PATIENT_SORT_SPECS: Record<PatientSort, SortSpec> = {
  '-intakeDate': { intakeDate: -1, _id: -1 },
  intakeDate: { intakeDate: 1, _id: 1 },
  name: { nameSortKey: 1, _id: 1 },
  '-name': { nameSortKey: -1, _id: -1 },
};

export const PATIENT_LIST_PROJECTION = {
  code: 1,
  name: 1,
  dateOfBirth: 1,
  gender: 1,
  phone: 1,
  condition: 1,
  severity: 1,
  careStatus: 1,
  intakeDate: 1,
  doctorIds: 1,
  activeDoctorCount: 1,
} as const;
