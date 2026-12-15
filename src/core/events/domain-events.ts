import type { Actor } from '@/modules/auth/auth.types';
import type { AssignmentDto, DoctorDto, PatientDto, TaxonomyDto, TaxonomyType, UserDto } from '@/shared';

export interface DomainEvents {
  'doctor.created': { doctor: DoctorDto; actor: Actor };
  'doctor.updated': { before: DoctorDto; after: DoctorDto; actor: Actor };
  'doctor.deleted': { doctor: DoctorDto; actor: Actor };
  'patient.created': { patient: PatientDto; actor: Actor; viaDoctorId?: string };
  'patient.updated': { before: PatientDto; after: PatientDto; actor: Actor };
  'patient.deleted': { patient: PatientDto; actor: Actor; endedAssignments: number };
  'assignment.created': { assignment: AssignmentDto; actor: Actor };
  'assignment.ended': { assignment: AssignmentDto; actor: Actor };
  'taxonomy.changed': {
    type: TaxonomyType;
    action: 'created' | 'updated' | 'deleted';
    taxonomy: TaxonomyDto;
    actor: Actor;
  };
  'user.created': { user: UserDto; actor: Actor };
  'user.updated': { userId: string; before: UserDto | null; after: UserDto; actor: Actor; reason: string };
  'auth.login': { userId: string; ip: string; userAgent: string; requestId: string };
  'auth.login_failed': {
    email: string;
    userId: string | null;
    ip: string;
    userAgent: string;
    reason: string;
    requestId: string;
  };
  'auth.logout': { userId: string; ip: string; userAgent: string; requestId: string };
  'auth.token_reuse_detected': {
    userId: string;
    familyId: string;
    ip: string;
    userAgent: string;
    requestId: string;
  };
}

export type DomainEventName = keyof DomainEvents;
