/** Every enum is `export const X = [...] as const; export type X = typeof X[number];`. */

export const ROLES = ['SUPER_ADMIN', 'ADMIN', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const DOCTOR_STATUSES = ['ACTIVE', 'ON_LEAVE', 'INACTIVE'] as const;
export type DoctorStatus = (typeof DOCTOR_STATUSES)[number];

export const SEVERITIES = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_RANK: Record<Severity, number> = { LOW: 0, MODERATE: 1, HIGH: 2, CRITICAL: 3 };

export const CARE_STATUSES = ['ADMITTED', 'OUTPATIENT', 'DISCHARGED'] as const;
export type CareStatus = (typeof CARE_STATUSES)[number];

export const GENDERS = ['MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED'] as const;
export type Gender = (typeof GENDERS)[number];

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const TAXONOMY_TYPES = ['SPECIALIZATION', 'CONDITION'] as const;
export type TaxonomyType = (typeof TAXONOMY_TYPES)[number];

export const ASSIGNMENT_STATUSES = ['ACTIVE', 'ENDED'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const END_REASONS = ['REMOVED_FROM_DOCTOR', 'PATIENT_DELETED'] as const;
export type EndReason = (typeof END_REASONS)[number];

export const SESSION_REVOKE_REASONS = [
  'LOGOUT',
  'ROTATED',
  'REUSE_DETECTED',
  'ADMIN',
  'PASSWORD_CHANGED',
  'USER_DISABLED',
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

export const TREND_METRICS = ['patients', 'doctors'] as const;
export type TrendMetric = (typeof TREND_METRICS)[number];

export const TREND_INTERVALS = ['day', 'week', 'month'] as const;
export type TrendInterval = (typeof TREND_INTERVALS)[number];

export const DISTRIBUTION_DIMENSIONS = [
  'condition',
  'severity',
  'careStatus',
  'gender',
  'ageGroup',
  'specialization',
] as const;
export type DistributionDimension = (typeof DISTRIBUTION_DIMENSIONS)[number];

export const DOCTOR_SORTS = [
  '-createdAt',
  'createdAt',
  'name',
  '-name',
  '-activePatientCount',
  'activePatientCount',
] as const;
export type DoctorSort = (typeof DOCTOR_SORTS)[number];

export const PATIENT_SORTS = ['-intakeDate', 'intakeDate', 'name', '-name'] as const;
export type PatientSort = (typeof PATIENT_SORTS)[number];

export const USER_SORTS = ['-createdAt', 'createdAt', 'name', '-name'] as const;
export type UserSort = (typeof USER_SORTS)[number];

/** Human labels for enum values (used by analytics distributions). */
export const SEVERITY_LABELS: Record<Severity, string> = {
  LOW: 'Low',
  MODERATE: 'Moderate',
  HIGH: 'High',
  CRITICAL: 'Critical',
};
export const CARE_STATUS_LABELS: Record<CareStatus, string> = {
  ADMITTED: 'Admitted',
  OUTPATIENT: 'Outpatient',
  DISCHARGED: 'Discharged',
};
export const GENDER_LABELS: Record<Gender, string> = {
  MALE: 'Male',
  FEMALE: 'Female',
  OTHER: 'Other',
  UNDISCLOSED: 'Undisclosed',
};
