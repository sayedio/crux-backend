import type { DoctorSort } from '@/shared';
import type { SortSpec } from '@/core/db/pagination';

/** Whitelisted sort → Mongo sort spec. `_id` is always the tie-breaker (deterministic pagination). */
export const DOCTOR_SORT_SPECS: Record<DoctorSort, SortSpec> = {
  '-createdAt': { createdAt: -1, _id: -1 },
  createdAt: { createdAt: 1, _id: 1 },
  name: { nameSortKey: 1, _id: 1 },
  '-name': { nameSortKey: -1, _id: -1 },
  '-activePatientCount': { activePatientCount: -1, _id: 1 },
  activePatientCount: { activePatientCount: 1, _id: 1 },
};

/** Fields returned by list endpoints (`searchTokens` is never loaded). */
export const DOCTOR_LIST_PROJECTION = {
  code: 1,
  name: 1,
  specialization: 1,
  hospital: 1,
  phone: 1,
  email: 1,
  status: 1,
  activePatientCount: 1,
  createdAt: 1,
} as const;

/** Minimal projection for embedding a doctor summary inside a patient response. */
export const DOCTOR_SUMMARY_PROJECTION = { code: 1, name: 1, specialization: 1 } as const;
