import type {
  AssignmentStatus,
  BloodGroup,
  CareStatus,
  DoctorStatus,
  EndReason,
  Gender,
  Role,
  Severity,
  TaxonomyType,
  UserStatus,
} from './enums';
import type { Permission } from './auth/permissions';

/** Response DTO types. All IDs are strings, all dates are ISO strings. */

export interface TaxonomyRef {
  key: string;
  label: string;
}
export interface UserRef {
  id: string;
  name: string;
}
export interface Address {
  line1?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
}
export interface AuthSessionDto {
  user: UserDto;
  permissions: Permission[];
}

export interface TaxonomyDto {
  id: string;
  type: TaxonomyType;
  key: string;
  label: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
}

export interface DoctorSummary {
  id: string;
  code: string;
  name: string;
  specialization: TaxonomyRef;
}
export interface DoctorListItemDto extends DoctorSummary {
  hospital: string;
  phone: string;
  email: string;
  status: DoctorStatus;
  activePatientCount: number;
  createdAt: string;
}
export interface DoctorDto extends DoctorListItemDto {
  version: number;
  updatedAt: string;
  createdBy: UserRef | null;
  updatedBy: UserRef | null;
}
export interface DoctorOptionDto extends DoctorSummary {
  hospital: string;
  activePatientCount: number;
}
export interface DoctorFacetsDto {
  specializations: { key: string; label: string; count: number }[];
  hospitals: { key: string; label: string; count: number }[];
  statuses: { key: DoctorStatus; count: number }[];
}

export interface PatientSummary {
  id: string;
  code: string;
  name: string;
}
export interface PatientListItemDto extends PatientSummary {
  age: number;
  gender: Gender;
  phone: string;
  condition: TaxonomyRef;
  severity: Severity;
  careStatus: CareStatus;
  intakeDate: string;
  doctors: DoctorSummary[];
  activeDoctorCount: number;
}
export interface PatientDto extends PatientListItemDto {
  dateOfBirth: string;
  email: string | null;
  bloodGroup: BloodGroup | null;
  address: Address | null;
  dischargedAt: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: UserRef | null;
  updatedBy: UserRef | null;
}
export interface PatientOptionDto extends PatientSummary {
  age: number;
  condition: TaxonomyRef;
  activeDoctorCount: number;
}

export interface AssignmentDto {
  id: string;
  doctor: DoctorSummary;
  patient: PatientSummary;
  status: AssignmentStatus;
  assignedAt: string;
  assignedBy: UserRef | null;
  endedAt: string | null;
  endedBy: UserRef | null;
  endReason: EndReason | null;
}

export interface SummaryDto {
  range: { from: string; to: string };
  doctors: { total: number; active: number; onLeave: number; newInRange: number; newPrevRange: number };
  patients: {
    total: number;
    critical: number;
    unassigned: number;
    admitted: number;
    newInRange: number;
    newPrevRange: number;
  };
  assignments: { active: number; avgPatientsPerDoctor: number };
}
export interface TrendDto {
  metric: 'patients' | 'doctors';
  interval: 'day' | 'week' | 'month';
  timezone: string;
  points: { bucket: string; count: number }[];
  total: number;
}
export interface PatientsPerDoctorDto {
  top: { doctor: DoctorSummary; activePatientCount: number }[];
  distribution: { bucket: '0' | '1–5' | '6–10' | '11–20' | '21–50' | '51+'; count: number }[];
}
export interface DistributionDto {
  dimension: string;
  total: number;
  items: { key: string; label: string; count: number; share: number }[];
}

export interface AuditLogDto {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  entityCode: string | null;
  summary: string;
  actor: UserRef | null;
  createdAt: string;
}
